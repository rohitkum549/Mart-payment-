export async function feedCamera(page, image) {
  // Keep the browser video and ZXing pipeline intact. Replace only the camera device.
  await page.evaluate(async (src) => {
    const frame = new Image();
    frame.src = src;
    await frame.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    const paint = () => {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 800, 540);
      ctx.drawImage(frame, (800 - frame.width) / 2, (540 - frame.height) / 2);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(20);
      const track = stream.getVideoTracks()[0];
      window.track = track;
      const timer = setInterval(() => {
        if (track.readyState === 'ended') clearInterval(timer);
        else paint();
      }, 50);
      return stream;
    };
  }, image);
}

export async function productCamera(page, barcode) {
  if (!(await page.evaluate(() => !!window.JsBarcode))) {
    await page.addScriptTag({ path: 'node_modules/jsbarcode/dist/JsBarcode.all.min.js' });
  }
  const image = await page.evaluate((value) => {
    const canvas = document.createElement('canvas');
    window.JsBarcode(canvas, value, { format: 'EAN13', width: 4, height: 200 });
    return canvas.toDataURL();
  }, barcode);
  await feedCamera(page, image);
}
