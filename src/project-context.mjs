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

// A derived record sees the overrides as its own properties. A class-backed
// host needs its real receiver for accessors and methods using private fields
// or builtin internal slots instead. Keep these cases explicit, nonmutating,
// and collapse successive class overlays back onto the same original host.
const brandedOverlays = new WeakMap();

function hasReceiverSensitivePrototype(base) {
  for (let prototype = Object.getPrototypeOf(base); prototype && prototype !== Object.prototype;
    prototype = Object.getPrototypeOf(prototype)) {
    const constructor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
    if (typeof constructor === 'function' && constructor !== Object) return true;
  }
  return false;
}

function overrideDescriptor(value) {
  return { value, writable: true, enumerable: true, configurable: true };
}

function withProjectContextValue(resolvedProjectContext, name, value) {
  const base = requireContextObject(resolvedProjectContext, 'resolved ProjectContext');
  const prior = brandedOverlays.get(base);
  if (!prior && !hasReceiverSensitivePrototype(base)) {
    return Object.create(Object.getPrototypeOf(base), {
      ...Object.getOwnPropertyDescriptors(base),
      [name]: overrideDescriptor(value)
    });
  }

  const original = prior?.original ?? base;
  const overrides = new Map(prior?.overrides ?? []);
  overrides.set(name, value);
  const descriptors = Object.getOwnPropertyDescriptors(original);
  const methodWrappers = new WeakMap();
  let derived;
  const preserveMethodReceiver = (method) => {
    if (!methodWrappers.has(method)) {
      methodWrappers.set(method, new Proxy(method, {
        apply(target, receiver, args) {
          return Reflect.apply(target, receiver === derived ? original : receiver, args);
        }
      }));
    }
    return methodWrappers.get(method);
  };

  // Own nonconfigurable data properties must expose the exact value on the
  // proxy target. Install method wrappers in the copied descriptors upfront.
  for (const property of Reflect.ownKeys(descriptors)) {
    const descriptor = descriptors[property];
    if (property !== 'constructor' && !overrides.has(property) && typeof descriptor.value === 'function') {
      descriptor.value = preserveMethodReceiver(descriptor.value);
    }
  }
  for (const [property, replacement] of overrides) {
    descriptors[property] = overrideDescriptor(replacement);
  }
  const target = Object.create(Object.getPrototypeOf(original), descriptors);
  derived = new Proxy(target, {
    get(local, property, receiver) {
      if (overrides.has(property) || property === 'constructor') return Reflect.get(local, property, receiver);
      const descriptor = Object.getOwnPropertyDescriptor(local, property);
      if (descriptor && Object.hasOwn(descriptor, 'value')) return Reflect.get(local, property, receiver);
      const inheritedOrComputed = Reflect.get(original, property, original);
      return typeof inheritedOrComputed === 'function' ? preserveMethodReceiver(inheritedOrComputed) : inheritedOrComputed;
    }
  });
  brandedOverlays.set(derived, { original, overrides });
  return derived;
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
