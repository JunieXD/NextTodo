import { appTasks } from '@ohos/hvigor-ohos-plugin';

// The version build.sh gives, as the other apps of the same commit have it; a build in DevEco is 0.1.0
// (docs/harmonyos.md#更新).
const commits = process.env.NEXTTODO_COMMITS;

export default {
  system: appTasks,
  plugins: [],
  config: {
    ohos: {
      overrides: commits ? { appOpt: { vendor: 'juniexd', versionCode: Number(commits), versionName: `0.1.${commits}` } } : {},
    },
  },
};
