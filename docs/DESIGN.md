# Hemitone material design notes

## Design references

- Apple’s [Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) explains lensing, lighting, separation from content and adaptation to accessibility settings. In Hemitone, glass belongs on interactive surfaces. Keep waveforms and time markings crisp.
- Apple’s [Get to know the new design system](https://developer.apple.com/videos/play/wwdc2025/356/) discusses grouping related tools and tinting the primary action. Keep the opening view focused on import, recording and saved projects. Once tracks exist, group playback, editing and zoom separately. Preserve undo after deleting the last clip.
- [Liquid Glass in the Browser](https://kube.io/blog/liquid-glass-css-svg/) describes displacement at curved edges. Hemitone uses a canvas implementation for its own generated background. It samples inward along a rounded rectangle’s normal near the rim. This limits the distortion to the artwork, leaving text and controls intact.

## Review changes

1. Check the import surface against both the brightest and darkest parts of the red background. A fine directional edge should remain visible without outlining every button.
2. Inspect loaded tracks, selection and a muted track under the pointer. Keep file names, waveform peaks and the playhead readable independently of highlights.
3. Test reduced transparency, reduced motion, keyboard focus and compact landscape. Refraction should disappear with reduced transparency. Pointer movement should have no effect with reduced motion.
4. Use the generated desktop and mobile screenshots from npm test. Test on physical Safari before making iOS compatibility claims. The web treatment approximates Apple’s material and does not use native rendering APIs.

## Motion and typography

Syne sets the wordmark and display headings. Space Grotesk handles controls and labels, with monospaced timing readouts. The local Latin variable fonts come from @fontsource-variable/syne 6.0.1 and @fontsource-variable/space-grotesk 6.0.2. The SIL Open Font License 1.1 notices are in web/fonts.

The home screen paints three layers on layout changes. Only two move, using CSS transforms on separate 19 and 26 second cycles. The refracted layer stays fixed to the import panel. Moving layers are limited to one megapixel each, and leaving the home screen releases the canvas backing stores. Motion pauses in hidden tabs and behind dialogs. Reduced motion disables both animations. View → Pause Home Waves controls movement for the session.
