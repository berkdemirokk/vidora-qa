// react-native stand-in for node tests: only what pure-ish modules read.
export const AppState = {
  currentState: "active",
  addEventListener: () => ({ remove() {} }),
};
