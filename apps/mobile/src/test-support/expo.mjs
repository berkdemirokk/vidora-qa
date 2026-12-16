export const nativeModules = new Map();
export const requireOptionalNativeModule = (name) => nativeModules.get(name) ?? null;
