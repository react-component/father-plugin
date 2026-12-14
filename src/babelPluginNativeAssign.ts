function shadowsObject(path: any, types: any) {
  if (path.scope.hasReference('Object')) {
    return true;
  }
  // TypeScript registers enum and namespace bindings only when it visits them.
  let found = false;
  types.traverseFast(path.node, (node: any) => {
    if (node.id?.name === 'Object') {
      found = true;
    }
  });
  return found;
}

// Let Father choose the JSX runtime. Only replace Babel's inline extends helper.
export default function nativeAssign({ types }: any) {
  return {
    visitor: {
      Program(path: any, { file }: any) {
        const generate = file.get('helperGenerator');
        let shadowed: boolean | undefined;
        file.set('helperGenerator', (name: string) => {
          const helper = generate?.(name);
          if (helper || name !== 'extends') {
            return helper;
          }
          shadowed ??= shadowsObject(path, types);
          if (shadowed) {
            return;
          }
          return types.memberExpression(
            types.identifier('Object'),
            types.identifier('assign'),
          );
        });
      },
    },
  };
}
