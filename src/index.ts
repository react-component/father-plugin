import { execSync } from 'child_process';
import type { IApi } from 'father';
import fs from 'fs-extra';
import { createRequire } from 'module';
import path from 'path';

const cwd = process.cwd();

const restrictedPackageDirectoryImports = [
  '@rc-component/*/es',
  '@rc-component/*/es/**',
  '@rc-component/*/lib',
  '@rc-component/*/lib/**',
  'rc-*/es',
  'rc-*/es/**',
  'rc-*/lib',
  'rc-*/lib/**',
];

const eslintRulesString = JSON.stringify({
  '@typescript-eslint/consistent-type-exports': 'error',
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        {
          group: restrictedPackageDirectoryImports,
          message:
            'Do not import package internals from es/lib. Import from the package root.',
        },
      ],
    },
  ],
}).replace(/"/g, '\\"');

// 检查 package.json 中是否有指定的 npm 包依赖
function checkNpmPackageDependency(packageJson: any, packageName: string) {
  return !!(
    (packageJson.dependencies && packageJson.dependencies[packageName]) ||
    (packageJson.devDependencies && packageJson.devDependencies[packageName])
  );
}

export default (api: IApi) => {
  // Keep this separate from the shared plugin: false must only disable interop.
  api.registerPlugins([
    {
      id: 'virtual: rc-cjs-default-interop',
      key: 'cjsDefaultInterop',
      config: {
        default: false,
        schema: (joi: any) => joi.boolean().strict(),
      },
    },
  ]);

  // Compile break if export type without consistent
  api.onStart(async () => {
    if (api.name !== 'build' && api.name !== 'dev') {
      return;
    }

    // Check resolved targets so inherited and format-specific configs take precedence.
    for (const output of [api.config.esm, api.config.cjs]) {
      const targets = output?.targets ?? api.config.targets;
      if (
        output &&
        targets?.chrome === 85 &&
        Object.keys(targets).length === 1 &&
        !Object.values(output.overrides ?? {}).some((item) => item.targets)
      ) {
        output.extraBabelPlugins = [
          ...(output.extraBabelPlugins ?? api.config.extraBabelPlugins ?? []),
          require.resolve('./babelPluginNativeAssign'),
        ];
      }
    }

    if (api.config.cjsDefaultInterop === true) {
      // Father 4 collects addJSTransformer before loading project plugins.
      // Register after initialization, against the project's actual Father instance.
      const projectRequire = createRequire(path.join(api.cwd, 'package.json'));
      const { addTransformer } = projectRequire('father/dist/builder/bundless');
      for (const id of ['babel', 'esbuild', 'swc']) {
        addTransformer({ id, transformer: require.resolve('./transformer') });
      }
    }

    if (api.name !== 'build') {
      return;
    }

    console.log('Check Typescript exports and rc package directory imports...');

    // Break if current project not install `@rc-component/np`
    const packageJson = await fs.readJson(path.join(cwd, 'package.json'));

    if (
      checkNpmPackageDependency(packageJson, 'np') &&
      !checkNpmPackageDependency(packageJson, '@rc-component/np')
    ) {
      console.log('Please install `@rc-component/np` instead of `np`.');
      process.exit(1);
    }

    const inputFolder = api.config.esm?.input || 'src/';

    const isEslintInstalled = checkNpmPackageDependency(packageJson, 'eslint');
    if (isEslintInstalled) {
      execSync(
        // Requires compatibility with Windows environment
        `npx eslint ${inputFolder} --ext .tsx,.ts --rule "${eslintRulesString}"`,
        {
          cwd,
          env: process.env,
          stdio: [process.stdin, process.stdout, process.stderr],
          encoding: 'utf-8',
        },
      );
    } else {
      console.log('ESLint is not installed, skip.');
    }
  });

  // modify default build config for all rc projects
  api.modifyDefaultConfig((memo) => {
    Object.assign(memo, {
      esm: {
        output: 'es',
        // transform all rc-xx/lib to rc-xx/es for esm build
        extraBabelPlugins: [require.resolve('./babelPluginImportLib2Es')],
      },
      cjs: {
        // specific platform to browser, father 4 build cjs for node by default
        platform: 'browser',
        output: 'lib',
      },
      targets: {
        chrome: 85,
      },
    } as typeof memo);

    return memo;
  });
};
