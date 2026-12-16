// react-native stand-in for node tests: only what pure-ish modules read.
export const Image = {
  getSize: (_uri, _success, fail) => fail(),
};
export const AppState = {
  currentState: "active",
  addEventListener: () => ({ remove() {} }),
};
