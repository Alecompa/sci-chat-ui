// Makes a copy of a picture that a model can look at: upright, on white, no larger than SIZE pixels, as JPEG. Run by osascript: picture.js FILE OUT SIZE  → {"w":…,"h":…}
// It uses the processor only: the graphics chip is often fully taken by the model at this moment, and then waits for minutes.
ObjC.import('AppKit'); ObjC.import('ImageIO');
function run([file, out, size]) {
  const src = $.CGImageSourceCreateWithURL($.NSURL.fileURLWithPath(file), $()); if (!src || $.CGImageSourceGetCount(src) < 1) return 'null';
  // Phones store pictures lying on their side with a note saying which way is up. The engine does not read that note; "WithTransform" applies it.
  const im = $.CGImageSourceCreateThumbnailAtIndex(src, 0, $({ kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: +size })); if (!im) return 'null';
  const w = +$.CGImageGetWidth(im), h = +$.CGImageGetHeight(im); if (!(w > 0 && h > 0)) return 'null';
  const b = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, w, h, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0), g = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(b), box = $.CGRectMake(0, 0, w, h);
  $.NSGraphicsContext.saveGraphicsState; $.NSGraphicsContext.setCurrentContext(g); $.NSColor.whiteColor.setFill; $.NSRectFill($.NSMakeRect(0, 0, w, h)); $.CGContextDrawImage(g.CGContext, box, im); $.NSGraphicsContext.restoreGraphicsState;
  const jpg = b.representationUsingTypeProperties($.NSBitmapImageFileTypeJPEG, $.NSDictionary.dictionaryWithObjectForKey(0.9, $.NSImageCompressionFactor));
  return jpg.writeToFileAtomically(out, true) ? JSON.stringify({ w, h }) : 'null';
}
