// Minimal react-native mock for Node-based logic tests.
export const Platform = {
  OS: 'ios' as string,
  select: <T>(options: { ios?: T; android?: T; default?: T }) => options.ios ?? options.default,
};
export const Alert = { alert: () => undefined };
