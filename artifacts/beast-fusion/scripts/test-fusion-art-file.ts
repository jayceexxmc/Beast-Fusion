import assert from 'node:assert/strict';
import { validateFusionArtFile, FUSION_ART_ACCEPT } from '../src/lib/fusion-art-file';
async function main() {
  const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16]);
  for (const type of ['image/jpeg', 'image/jpg', 'image/pjpeg', '', 'application/octet-stream']) {
    const file = await validateFusionArtFile(new File([jpeg], 'photo.JPG', { type }));
    assert.equal(file.type, 'image/jpeg');
    assert.equal(file.name, 'photo.JPG');
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), jpeg);
  }
  assert.equal((await validateFusionArtFile(new File([jpeg], 'photo.jpeg'))).type, 'image/jpeg');
  await assert.rejects(validateFusionArtFile(new File(['GIF89a'], 'pretend.jpg', { type: 'image/jpeg' })), /not a JPG/);
  await assert.rejects(validateFusionArtFile(new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'large.jpg', { type: 'image/jpeg' })), /8 MB/);
  await assert.rejects(validateFusionArtFile(new File(['PDF'], 'document.pdf', { type: 'application/pdf' })), /Choose/);
  assert(FUSION_ART_ACCEPT.includes('.jpg') && FUSION_ART_ACCEPT.includes('.jpeg'));
  console.log('Fusion JPG validation passed: JPEG aliases, missing MIME, uppercase extensions, original bytes, invalid images and size limits.');
}
void main();
