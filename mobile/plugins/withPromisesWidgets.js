const { withXcodeProject, withEntitlementsPlist } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const name = 'PromisesHome';
const group = 'group.com.onenetservers.ignitepromises.widgets';
const groupsKey = 'com.apple.security.application-groups';
function addTarget(project, config, bundle) {
  const objects = project.hash.project.objects;
  const existing = Object.values(objects.PBXNativeTarget).find(t => t.name?.replace(/"/g, '') === name);
  if (existing) return;
  // A fresh Expo project has no target dependencies. node-xcode needs both
  // sections to exist before addTarget can wire the extension to the app.
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};
  const target = project.addTarget(name, 'app_extension', name, bundle);
  project.addBuildPhase([name + '/' + name + '.swift'], 'PBXSourcesBuildPhase', 'Sources', target.uuid);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
  project.addBuildPhase([name + '/PrivacyInfo.xcprivacy'], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
  for (const ref of Object.values(objects.PBXFileReference)) {
    if (typeof ref !== 'object') continue;
    const file = ref.path?.replace(/"/g, '');
    if (!file?.startsWith(name + '/') && file !== name + '.appex' && !file?.endsWith('/PrivacyInfo.xcprivacy')) continue;
    if (file.startsWith(name + '/')) ref.sourceTree = 'SOURCE_ROOT';
    if (file.endsWith('.xcprivacy')) ref.lastKnownFileType = 'text.xml';
    for (const key of Object.keys(ref)) if (ref[key] === undefined) delete ref[key];
  }
  // Embed before CocoaPods' script phases to avoid a build dependency cycle.
  const phases = project.getFirstTarget().firstTarget.buildPhases;
  const embed = phases.findIndex(p => objects.PBXCopyFilesBuildPhase[p.value]?.dstSubfolderSpec == 13);
  const script = phases.findIndex(p => p.comment === 'Bundle React Native code and images');
  if (script >= 0 && embed > script) phases.splice(script, 0, phases.splice(embed, 1)[0]);
  const list = objects.XCConfigurationList[target.pbxNativeTarget.buildConfigurationList];
  for (const { value } of list.buildConfigurations) {
    Object.assign(objects.XCBuildConfiguration[value].buildSettings, {
      APPLICATION_EXTENSION_API_ONLY: 'YES',
      CODE_SIGN_ENTITLEMENTS: name + '/' + name + '.entitlements',
      IPHONEOS_DEPLOYMENT_TARGET: '16.4',
      TARGETED_DEVICE_FAMILY: '"1,2"',
      SWIFT_VERSION: '5.0',
      SKIP_INSTALL: 'YES',
      CURRENT_PROJECT_VERSION: config.ios.buildNumber || '1',
      MARKETING_VERSION: config.version || '1.0.0',
      CODE_SIGN_STYLE: 'Automatic',
    });
  }
}
module.exports = function withPromisesWidgets(config) {
  // EAS inspects the app config before running the Xcode mods.
  const entitlements = (config.ios.entitlements ??= {});
  entitlements[groupsKey] = Array.from(new Set([...(entitlements[groupsKey] || []), group]));
  const privacy = (config.ios.privacyManifests ??= {});
  const access = (privacy.NSPrivacyAccessedAPITypes ??= []);
  if (!access.some(a => a.NSPrivacyAccessedAPITypeReasons?.includes('1C8F.1'))) {
    access.push({
      NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults',
      NSPrivacyAccessedAPITypeReasons: ['1C8F.1'],
    });
  }
  const bundle = config.ios.bundleIdentifier + '.home';
  const eas = ((config.extra ??= {}).eas ??= {});
  const build = (eas.build ??= {});
  const experimental = (build.experimental ??= {});
  const ios = (experimental.ios ??= {});
  ios.appExtensions = [
    ...(ios.appExtensions || []).filter(e => e.targetName !== name),
    {targetName:name,bundleIdentifier:bundle,entitlements:{[groupsKey]:[group]}}
  ];
  config = withEntitlementsPlist(config, mod => {
    mod.modResults[groupsKey] = Array.from(new Set([...(mod.modResults[groupsKey] || []), group]));
    return mod;
  });
  return withXcodeProject(config, mod => {
    const dir = path.join(mod.modRequest.platformProjectRoot, name);
    fs.mkdirSync(dir, {recursive:true});
    for (const file of [name + '.swift', name + '.entitlements', name + '-Info.plist', 'PrivacyInfo.xcprivacy']) {
      fs.copyFileSync(path.join(__dirname, name, file), path.join(dir, file));
    }
    addTarget(mod.modResults, mod, bundle);
    return mod;
  });
};
