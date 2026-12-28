// Draws one page of a PDF, or a part of it, as a JPEG that a model can look at. Run by osascript: page.js FILE PAGE X Y W H SIZE OUT  → {"w":…,"h":…}
// X Y W H say which part, as fractions of the page from its top left corner; SIZE² is the number of pixels, less a little. It uses the processor only (see picture.js).
ObjC.import('PDFKit'); ObjC.import('AppKit');
function run([file, page, x, y, w, h, size, out]) {
  const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(file)); if (d.isNil() || d.isLocked || +page > d.pageCount) return 'null'; const p = d.pageAtIndex(+page - 1), box = p.boundsForBox($.kPDFDisplayBoxCropBox).size, turned = p.rotation % 180 !== 0;
  const PW = turned ? box.height : box.width, PH = turned ? box.width : box.height; if (!(PW > 0 && PH > 0)) return 'null'; const k = Math.min(+size * Math.sqrt(0.94 / (PW * w * PH * h)), 6), W = Math.max(1, Math.round(PW * w * k)), H = Math.max(1, Math.round(PH * h * k));
  const b = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, W, H, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0), g = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(b), c = g.CGContext;
  $.NSGraphicsContext.saveGraphicsState; $.NSGraphicsContext.setCurrentContext(g); $.NSColor.whiteColor.setFill; $.NSRectFill($.NSMakeRect(0, 0, W, H));
  $.CGContextTranslateCTM(c, -PW * x * k, -PH * (1 - y - h) * k); $.CGContextScaleCTM(c, k, k); p.drawWithBoxToContext($.kPDFDisplayBoxCropBox, c); $.NSGraphicsContext.restoreGraphicsState;
  const jpg = b.representationUsingTypeProperties($.NSBitmapImageFileTypeJPEG, $.NSDictionary.dictionaryWithObjectForKey(0.85, $.NSImageCompressionFactor));
  return jpg.writeToFileAtomically(out, true) ? JSON.stringify({ w: W, h: H }) : 'null';
}
