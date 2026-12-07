import assert from 'node:assert/strict';
import { clampCrop, cropAtPosition, drawRect, fillCrop, fitCrop, minZoom } from './admin-art-crop';

assert.equal(minZoom(800, 400), 0.5);
assert.deepEqual(drawRect(fillCrop(),800,400,1024),{x:-512,y:0,w:2048,h:1024});
assert.deepEqual(drawRect(fitCrop(800,400),800,400,1024),{x:0,y:256,w:1024,h:512});
assert.deepEqual(drawRect(fitCrop(400,800),400,800,1024),{x:256,y:0,w:512,h:1024});
for(const [w,h] of [[1024,1024],[800,400],[400,800],[4000,100],[100,4000]]){
 for(const zoom of [0,0.2,1,1.5,4,20,NaN])for(const ox of [-100,-0.2,0,0.2,100]) {
  const crop=clampCrop({zoom,ox,oy:ox},w,h),a=drawRect(crop,w,h,1),b=drawRect(crop,w,h,1024);
  assert(crop.zoom>=minZoom(w,h)&&crop.zoom<=4);
  for(const key of ['x','y','w','h'] as const)assert(Math.abs(a[key]*1024-b[key])<0.0001,'Preview and saved pixels must agree');
  if(a.w>=1){assert(a.x<=0.00001);assert(a.x+a.w>=0.99999)}else{assert(a.x>=-0.00001);assert(a.x+a.w<=1.00001)}
  if(a.h>=1){assert(a.y<=0.00001);assert(a.y+a.h>=0.99999)}else{assert(a.y>=-0.00001);assert(a.y+a.h<=1.00001)}
 }
}
console.log('PASS crop geometry: square/wide/tall, fit/fill, bounded zoom and drag, identical preview/output geometry.');

const portraitAspect = 9 / 16;
assert.equal(minZoom(1600,900,portraitAspect), Math.min(1/1600,(1/portraitAspect)/900) / Math.max(1/1600,(1/portraitAspect)/900));
for(const [w,h] of [[1600,900],[900,1600],[4096,256],[256,4096]]) {
 for(const zoom of [minZoom(w,h,portraitAspect),0.75,1,1.4,3]) {
  for(const [x,y] of [[0,0],[50,50],[100,100],[20,85]]) {
   const crop=cropAtPosition(x,y,zoom,w,h,portraitAspect);
   const preview=drawRect(crop,w,h,180,320);
   const output=drawRect(crop,w,h,900,1600);
   for(const key of ['x','y','w','h'] as const)
    assert(Math.abs(preview[key]*5-output[key])<0.0001,'Portrait preview and saved pixels must use identical crop geometry');
  }
 }
}
console.log('PASS portrait feature crop: 9:16 preview and WebP export share the exact same crop geometry.');
