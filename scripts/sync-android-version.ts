import fs from 'node:fs';
import path from 'node:path';
import { syncGradleVersionText } from '../src/audio/androidBundle';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as {
  version?: string;
};
const version = pkg.version?.trim() || '2.1.1';
const gradlePath = path.join(ROOT_DIR, 'android/app/build.gradle');

if (fs.existsSync(gradlePath)) {
  const before = fs.readFileSync(gradlePath, 'utf8');
  const after = syncGradleVersionText(before, version);
  if (after !== before) {
    fs.writeFileSync(gradlePath, after, 'utf8');
    console.log(`Synced android/app/build.gradle to v${version}`);
  }
}
