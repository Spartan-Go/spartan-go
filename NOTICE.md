# Third-party notices

Spartan Go's own code and text have no license yet: see "License" in the [README](README.md). Some parts were made by other people. They keep their own licenses, and this page gives the credit each one asks for.

| Part                     | Made by                       | License                   | Where it is                                                              |
| ------------------------ | ----------------------------- | ------------------------- | ------------------------------------------------------------------------ |
| Quicksand (font)         | The Quicksand Project Authors | SIL Open Font License 1.1 | `src/lib/assets/fonts/quicksand-var.woff2`                               |
| Nunito (font)            | The Nunito Project Authors    | SIL Open Font License 1.1 | `src/lib/assets/fonts/nunito-var.woff2`                                  |
| Solar Icon Set (icons)   | 480 Design                    | CC BY 4.0                 | the glyphs in `src/lib/ui/icons.js`                                      |
| Motion numbers           | Kyant (AndroidLiquidGlass)    | Apache License 2.0        | `src/lib/ui/glass-interact.js`                                           |
| Design system and tokens | The maker                     | none chosen yet           | `src/app.css`, `src/lib/ui/glass-interact.*`, `src/lib/ui/glass-lens.js` |

## Fonts: Quicksand and Nunito

Both are variable fonts under the SIL Open Font License, Version 1.1. They are served from the app itself, never from another website, and they are used unmodified.

- Quicksand: Copyright 2019 The Quicksand Project Authors (<https://github.com/andrew-paglinawan/QuicksandFamily.git>), with Reserved Font Name "Quicksand".
- Nunito: Copyright 2014 The Nunito Project Authors (<https://github.com/googlefonts/nunito>).

The full license text is in [`static/licenses/OFL.txt`](static/licenses/OFL.txt). It sits in `static/` on purpose, so the Settings page can link to it.

## Icons: Solar Icon Set

The icons are from the Solar Icon Set by 480 Design, licensed under [Creative Commons Attribution 4.0 (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).

- Source: <https://github.com/480-Design/Solar-Icon-Set>. The set is also listed, with its license, at <https://icon-sets.iconify.design/solar/>.
- Changes: the glyphs were **modified**. They are inlined as SVG, resized, recoloured with `currentColor`, and their secondary tone is set to 0.45. Only the glyphs the app uses are included.
- This credit is also printed in the app, in the footer of the Settings page.

## Motion numbers: AndroidLiquidGlass

The numbers that drive the press-stretch and touch glow on glass buttons (springs, growth, glow size) come from Kyant's LiquidButton and InteractiveHighlight in the project **AndroidLiquidGlass** (<https://github.com/Kyant0/AndroidLiquidGlass>), which is licensed under the Apache License, Version 2.0. They reached this repository through a port to the web, the Glass Lab, as the header of `src/lib/ui/glass-interact.js` says.

- No file from that project is included here. The numbers and the shape of the effect were written again in JavaScript and CSS, so `src/lib/ui/glass-interact.js` is a **modified** work: the springs drive the CSS `scale` and `translate` properties, and with reduced motion the CSS shows one fixed step.
- The copyright notice that belongs to the original is the one in the LICENSE file of that project.
- The license says a copy must travel with the work: it is in [`docs/licenses/Apache-2.0.txt`](docs/licenses/Apache-2.0.txt). Its notice reads:

```text
Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

## The maker's own design system

The design tokens in `src/app.css` (colors, type scale, spacing, glass materials), the press glass (`src/lib/ui/glass-interact.js` and `.css`) and the lens (`src/lib/ui/glass-lens.js`) follow the maker's own design system, the maker's design system v19. The files say where each came from. The places where the app knowingly differs are in [docs/design-deviations.md](docs/design-deviations.md).

## Packages and data

- Svelte and SvelteKit (both MIT) and the other packages in `package.json` are installed from npm by `npm ci`. They are not copied into this repository and keep their own licenses.
- The bell times come from the school's published bell schedule, and the events from the school district's public calendar feed. The feed is read by the server and is not stored here. Spartan Go is not an official school app.

If you add something made by someone else (a font, an icon, a library, code, a picture), add it to this page in the same change.
