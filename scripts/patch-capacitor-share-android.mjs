import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const LEGACY_IMPORT = 'import androidx.core.content.FileProvider;';
const COMPAT_IMPORT = 'import androidx.core.content.ContextCompat;';
const LEGACY_REGISTRATION =
  '        getActivity().registerReceiver(broadcastReceiver, new IntentFilter(Intent.EXTRA_CHOSEN_COMPONENT));';
const COMPAT_REGISTRATION = `        ContextCompat.registerReceiver(
            getContext(),
            broadcastReceiver,
            new IntentFilter(Intent.EXTRA_CHOSEN_COMPONENT),
            ContextCompat.RECEIVER_EXPORTED
        );`;

const LEGACY_CHOOSER_CALLBACK =
  'PendingIntent.getBroadcast(getContext(), 0, new Intent(Intent.EXTRA_CHOSEN_COMPONENT), flags);';
const COMPAT_CHOOSER_CALLBACK = `PendingIntent.getBroadcast(
                getContext(),
                0,
                new Intent(Intent.EXTRA_CHOSEN_COMPONENT).setPackage(getContext().getPackageName()),
                flags
            );`;

export function patchCapacitorShareSource(source) {
  const receiverPatched = source.includes(COMPAT_IMPORT) && source.includes(COMPAT_REGISTRATION);
  const chooserPatched = source.includes(COMPAT_CHOOSER_CALLBACK);
  const hasLegacyReceiver = source.includes(LEGACY_IMPORT) && source.includes(LEGACY_REGISTRATION);
  if ((!receiverPatched && !hasLegacyReceiver) ||
      (!chooserPatched && !source.includes(LEGACY_CHOOSER_CALLBACK))) {
    throw new Error(
      'Unsupported @capacitor/share Android source. Review the dependency before changing the compatibility patch.',
    );
  }

  const patched = receiverPatched
    ? source
    : source.replace(LEGACY_IMPORT, `${COMPAT_IMPORT}\n${LEGACY_IMPORT}`)
      .replace(LEGACY_REGISTRATION, COMPAT_REGISTRATION);
  return {
    source: patched.replace(LEGACY_CHOOSER_CALLBACK, COMPAT_CHOOSER_CALLBACK),
    changed: !receiverPatched || !chooserPatched,
  };
}

export async function patchInstalledCapacitorShare(projectRoot = process.cwd()) {
  const sourcePath = path.join(
    projectRoot,
    'node_modules',
    '@capacitor',
    'share',
    'android',
    'src',
    'main',
    'java',
    'com',
    'capacitorjs',
    'plugins',
    'share',
    'SharePlugin.java',
  );
  const source = await readFile(sourcePath, 'utf8');
  const result = patchCapacitorShareSource(source);

  if (result.changed) {
    await writeFile(sourcePath, result.source, 'utf8');
    console.log('Patched @capacitor/share 5.0.8 for Android 14+ chooser callbacks and receiver registration.');
  } else {
    console.log('@capacitor/share Android compatibility patch already applied.');
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  await patchInstalledCapacitorShare();
}
