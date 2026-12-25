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

// Preserve ordinary top-level record state for later publication recompilation.
// Host instances with receiver-sensitive prototypes cannot be cloned faithfully:
// their factory must provide stable locale-specific state for each evaluation.
export function capturePublicationProjectContext(resolvedProjectContext) {
  const base = requireContextObject(resolvedProjectContext, 'resolved ProjectContext');
  if (brandedOverlays.has(base) || hasReceiverSensitivePrototype(base)) return base;
  return Object.create(Object.getPrototypeOf(base), Object.getOwnPropertyDescriptors(base));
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
  const prototype = Object.getPrototypeOf(original);
  // Carry the previous overlay's live own descriptors, not a historical map
  // of original values. Compiler-local changes must survive a later overlay.
  const originalDescriptors = Object.getOwnPropertyDescriptors(original);
  const descriptors = Object.getOwnPropertyDescriptors(base);
  const overrides = new Set([...prior?.overrides ?? []].filter((property) => Object.hasOwn(descriptors, property)));
  overrides.add(name);
  const methodWrappers = new WeakMap();
  const methodSources = new WeakMap();
  let derived;
  const preserveMethodReceiver = (method) => {
    if (!methodWrappers.has(method)) {
      const wrapper = new Proxy(method, {
        apply(target, receiver, args) {
          return Reflect.apply(target, receiver === derived ? original : receiver, args);
        }
      });
      methodWrappers.set(method, wrapper);
      methodSources.set(wrapper, method);
    }
    return methodWrappers.get(method);
  };

  // Own nonconfigurable data properties must expose the exact value on the
  // proxy target. Rewrap only original host methods; compiler-local functions
  // keep their own receiver semantics.
  for (const property of Reflect.ownKeys(descriptors)) {
    const descriptor = descriptors[property];
    if (property === 'constructor' || overrides.has(property) || typeof descriptor.value !== 'function') continue;
    const source = prior?.methodSources.get(descriptor.value)
      ?? (Object.hasOwn(originalDescriptors, property) && originalDescriptors[property].value === descriptor.value
        ? descriptor.value : null);
    if (source) descriptor.value = preserveMethodReceiver(source);
  }
  descriptors[name] = overrideDescriptor(value);
  const target = Object.create(prototype, descriptors);
  const isOriginalOwnAccessor = (property, descriptor) => {
    const originalDescriptor = Object.hasOwn(originalDescriptors, property) ? originalDescriptors[property] : null;
    return !Object.hasOwn(descriptor, 'value') && originalDescriptor
      && descriptor.get === originalDescriptor.get && descriptor.set === originalDescriptor.set;
  };
  const inheritedDescriptor = (property) => {
    for (let owner = prototype; owner != null; owner = Object.getPrototypeOf(owner)) {
      const descriptor = Object.getOwnPropertyDescriptor(owner, property);
      if (descriptor) return { owner, descriptor };
    }
    return undefined;
  };
  const hasLocalOverride = (local, property) => overrides.has(property) && Object.hasOwn(local, property);
  derived = new Proxy(target, {
    get(local, property, receiver) {
      if (hasLocalOverride(local, property) || property === 'constructor') return Reflect.get(local, property, receiver);
      const descriptor = Object.getOwnPropertyDescriptor(local, property);
      if (descriptor) {
        if (!isOriginalOwnAccessor(property, descriptor)) return Reflect.get(local, property, receiver);
        const computed = descriptor.get ? Reflect.apply(descriptor.get, original, []) : undefined;
        return typeof computed === 'function' ? preserveMethodReceiver(computed) : computed;
      }
      // A deleted own property must not be resurrected from the original.
      // Inherited class getters/methods still use the original receiver.
      const inherited = inheritedDescriptor(property);
      if (inherited?.owner === Object.prototype) return Reflect.get(local, property, receiver);
      const inheritedValue = prototype == null ? undefined : Reflect.get(prototype, property, original);
      return typeof inheritedValue === 'function' ? preserveMethodReceiver(inheritedValue) : inheritedValue;
    },
    set(local, property, replacement, receiver) {
      if (hasLocalOverride(local, property)) return Reflect.set(local, property, replacement, receiver);
      const own = Object.getOwnPropertyDescriptor(local, property);
      const hostAccessor = own
        ? (isOriginalOwnAccessor(property, own) ? own : null)
        : inheritedDescriptor(property)?.descriptor;
      if (hostAccessor && typeof hostAccessor.set === 'function') {
        // A host setter must not receive an unbranded proxy or mutate the
        // original instance. Shadow it with a compiler-local data property,
        // as a copied context would; retain nonconfigurable own invariants.
        if ((own && !own.configurable) || receiver == null
          || (typeof receiver !== 'object' && typeof receiver !== 'function')) return false;
        return Reflect.defineProperty(receiver, property, {
          ...overrideDescriptor(replacement),
          enumerable: own?.enumerable ?? true
        });
      }
      return Reflect.set(local, property, replacement, receiver);
    }
  });
  brandedOverlays.set(derived, { original, overrides, methodSources });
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
