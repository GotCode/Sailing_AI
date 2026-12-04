// In-memory AsyncStorage mock.
const store = new Map<string, string>();

const AsyncStorage = {
  getItem: async (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: async (key: string, value: string) => {
    store.set(key, value);
  },
  removeItem: async (key: string) => {
    store.delete(key);
  },
  clear: async () => {
    store.clear();
  },
};

export default AsyncStorage;
