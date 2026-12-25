function requireContextObject(value, label) {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}

export function resolveProjectContext(projectContext, variant) {
  if (projectContext == null) return {};
  if (typeof projectContext === 'function') {
    return requireContextObject(projectContext(variant), 'projectContext factory result');
  }
  return requireContextObject(projectContext, 'projectContext');
}

// Keep both own descriptors and inherited property access when deriving a
// publication context; a spread drops nonenumerable and prototype members.
function withProjectContextValue(resolvedProjectContext, name, value) {
  const base = requireContextObject(resolvedProjectContext, 'resolved ProjectContext');
  const derived = Object.create(Object.getPrototypeOf(base), {
    ...Object.getOwnPropertyDescriptors(base),
    [name]: { value, writable: true, enumerable: true, configurable: true }
  });
  return new Proxy(derived, {
    get(target, property, receiver) {
      // A copied object has no class-private brand. Existing accessors must
      // run with their original receiver, including inherited/private-backed
      // getters, while explicitly overlaid data properties remain local.
      for (let owner = target; owner != null; owner = Object.getPrototypeOf(owner)) {
        const descriptor = Object.getOwnPropertyDescriptor(owner, property);
        if (!descriptor) continue;
        if (Object.hasOwn(descriptor, 'get')) return Reflect.get(base, property, base);
        break;
      }
      return Reflect.get(target, property, receiver);
    }
  });
}

export function withProjectPublicationSiteOrigin(resolvedProjectContext, publicationSiteOrigin) {
  return withProjectContextValue(resolvedProjectContext, 'publicationSiteOrigin', publicationSiteOrigin);
}

export function withProjectResourceResolver(resolvedProjectContext, resolveResource) {
  if (typeof resolveResource !== 'function') {
    throw new Error('resolveResource must be a function');
  }
  return withProjectContextValue(resolvedProjectContext, 'resolveResource', resolveResource);
}
