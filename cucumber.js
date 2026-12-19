import { registerHooks } from 'node:module'
import { register } from 'tsx/esm/api'

register()

const reactNativeDouble = new URL('./panel/client/testing/react-native-double.ts', import.meta.url).href

const childProcessDouble = new URL('./features/support/child-process-double.ts', import.meta.url).href
const daemonSnapshotWiring = new URL('./daemon/src/snapshot/index.ts', import.meta.url).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'node:child_process' && context.parentURL === daemonSnapshotWiring) {
      return nextResolve(childProcessDouble, context)
    }
    return nextResolve(specifier === 'react-native' ? reactNativeDouble : specifier, context)
  },
})

export default {
  paths: ['features/**/*.feature'],
  tags: 'not @manual and not @wip',
  import: ['features/steps/**/*.ts'],
  // #262 S3: a plain `npx cucumber-js` writes the report the capture hook reads, at a fixed path, so
  // no agent has to name a flag. A target-less format goes to stdout and a targeted one becomes a file
  // entry (@cucumber/cucumber lib/api/convert_configuration.js:39-51), so the human formatter stays
  // beside the json one and a plain run still prints its results.
  format: ['progress', 'json:reports/cucumber/cucumber.json'].map((entry) =>
    entry === 'json:reports/cucumber/cucumber.json' && process.env.CUCUMBER_REPORT_PATH !== undefined
      ? `json:${process.env.CUCUMBER_REPORT_PATH}`
      : entry
  ),
}
