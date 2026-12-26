// Reanimated and Worklets each ship a Jest resolver that picks their JS-safe files
// instead of the native ones, which throw under Jest. Reanimated's includes Worklets'.
//
// Both decide by looking for their package name anywhere in `options.basedir`. pnpm's
// virtual store breaks that: a folder like
// `expo-modules-core@57.0.14_react-native-worklets@0.10.1_.../node_modules/...`
// carries the name of a peer dependency, and unrelated packages lose their native
// files (e.g. `expo-glass-effect`'s `GlassView.ios.tsx`).
//
// So they are shown the path inside the last `node_modules` only, and the real one is
// put back to resolve the file.
const shipped = require('react-native-reanimated/jest/resolver')

module.exports = (request, options) => {
  const { basedir, defaultResolver } = options
  const start = basedir.lastIndexOf('/node_modules/')
  return shipped(request, {
    ...options,
    basedir: start < 0 ? '' : basedir.slice(start),
    defaultResolver: (path, resolved) => defaultResolver(path, { ...resolved, basedir }),
  })
}
