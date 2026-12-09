// Metro (Expo's bundler) configuration: Expo's defaults, plus the shared package.
//
// @sailing-ai/shared (packages/shared, an npm workspace) holds code used by both the app and the
// backend. The app bundles its TypeScript source directly, on every platform (web, iOS,
// Android), so there is nothing to build first and edits show up straight away.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const SHARED_PACKAGE = '@sailing-ai/shared';
const SHARED_SOURCE = path.resolve(__dirname, 'packages/shared/src/index.ts');

const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === SHARED_PACKAGE) return { type: 'sourceFile', filePath: SHARED_SOURCE };
  return (upstreamResolveRequest || context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
