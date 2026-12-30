# color

Converts colors between hex strings, RGB objects and CSS color strings, and derives a darker, more transparent variation of a hex color.

[`getColorVariation`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/color/#api-getColorVariation) only darkens. It multiplies each channel by `intensity / 255` and uses the same factor as the alpha, so `255` returns the color unchanged and opaque, and lower values move it toward transparent black. It returns an [`rgba()`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color_value/rgb) string, not hex.

The conversions throw rather than return a fallback: [`hexToRgb`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/color/#api-hexToRgb) on anything but 3, 4, 6 or 8 hex digits, [`rgbStringToHex`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/color/#api-rgbStringToHex) on a string that is not [`rgb()`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color_value/rgb) or [`rgba()`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color_value/rgb) with channels from 0 to 255 and alpha from 0 to 1, and [`rgbToHex`](https://www.hyperfrontend.dev/docs/libraries/utils/ui/color/#api-rgbToHex) on the same ranges. Fractional channels are rounded.
