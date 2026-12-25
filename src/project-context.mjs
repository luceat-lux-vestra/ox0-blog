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
  return Object.create(Object.getPrototypeOf(base), {
    ...Object.getOwnPropertyDescriptors(base),
    [name]: { value, writable: true, enumerable: true, configurable: true }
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
