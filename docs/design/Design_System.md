# Design System
BKW Digital CI/CD Brief 
https://fuse.bkw.com/?path=/docs/welcome--docs

## 1. Visual Theme & Atmosphere

The BKW digital visual language should feel clear, confident, modern, and recognizably Swiss in its precision. It should not feel generic, playful, noisy, or trend-chasing. The overall impression is restrained but strong: high clarity, high legibility, low visual clutter, and deliberate brand expression through typography, spacing, and color roles.

The design system should communicate:

- confidence without arrogance
- structure without stiffness
- energy without visual chaos
- corporate reliability with a contemporary digital feel

This brand language should work across both corporate and product-facing touchpoints. It should feel authored and intentional, not like default framework styling.

## 2. Color Palette & Roles

![BKW color overview](/design-brief/colors.png)

Figma source summary:

> Die Markenfarben verbinden Herkunft, positive Energie und Menschlichkeit. Orange steht fÃ¼r Tatkraft und Dynamik. Die BlautÃ¶ne verweisen auf unsere Schweizer Wurzeln und betonen StabilitÃ¤t und VerlÃ¤sslichkeit.

### Core palette

- **Electric Orange** `#FF4100`: brand accent, energy, activation, emphasis
- **Aareblau** `#155C6B`: trust, stability, primary interaction tone
- **Gletscherblau** `#86FFE5`: fresh contrast, supporting accent, on-primary contrast in darker contexts
- **Grau** `#EFEEED`: soft neutral surface tone

### Color role guidance

- Orange is the brand accent. Use it with intent for emphasis, key highlights, and selected action moments.
- Blue tones carry trust, stability, and interaction semantics.
- Neutral tones should carry most backgrounds and surfaces.
- Strong contrast between foreground and surface is essential.
- Colors should be chosen by semantic role first, by visual similarity second.

### Semantic color usage

![BKW semantic token example](/design-brief/semantic-tokens.png)

Figma source summary:

> Die Semantic Tokens weisen den Farben der Palette eine Funktion zu. Dies ermÃ¶glicht einfaches Theming und gewÃ¤hrleistet Konsistenz Ã¼ber alle Produkte hinweg.

Implementation guidance:

- prefer semantic roles such as `foreground`, `surface`, `background`, and `action`
- avoid hardcoded hex values when matching tokens already exist
- keep the meaning of colors stable across themes and states
- use semantic tokens as the default implementation API

## 3. Typography Rules

![BKW Favorit typography reference](/design-brief/typography.png)

Figma source summary:

> Die BKW Favorit bildet die Grundlage der typografischen Gestaltung. Der breite Schnitt verleiht der Kommunikation Klarheit, Kraft und Wiedererkennbarkeit.

### Typography system

- **BKW Favorit** is the main body-text foundation
- **BKW Favorit Extended** is used for stronger brand moments such as headings, labels, and prominent interface text
- the typography should feel strong, clear, and highly legible rather than decorative

### Hierarchy rules

- use `BKW Favorit Extended` for headings, labels, and strong navigational emphasis
- use `BKW Favorit` for body copy and longer reading
- preserve a strong heading-to-body contrast
- avoid ad hoc font sizes when tokenized scales already exist
- favor clarity and hierarchy over density

### Typescale guidance

Figma source summary:

> Die Typescale umfasst alle SchriftrÃ¶ÃŸen, die bei der BKW an digitalen Touchpoints eingesetzt werden kÃ¶nnen.

The digital typescale should be reused consistently across pages and components. Typography should be token-led, not manually improvised per screen.

## 4. Component Stylings

### Logo

![BKW logo reference](/design-brief/logo.png)

Figma source summary:

> Das neue Logo Ã¼bersetzt die Transformation der BKW in eine klare, kraftvolle Form. Die Verbindung der drei Buchstaben steht fÃ¼r unser Zusammenwachsen, das BÃ¼ndeln unserer KrÃ¤fte â€“ und den Anspruch, vorwÃ¤rts zu machen fÃ¼r eine lebenswerte Welt.

Logo rules:

- use approved logo assets only
- do not redraw, distort, restyle, or approximate the logo
- preserve official spacing, proportion, and lockup behavior
- validate major logo usage decisions against the Figma source

Canonical repo implementation:

- component: `packages/core/src/components/logo/logo.tsx`
- docs: `packages/core/src/components/logo/readme.md`
- styles: `packages/core/src/components/logo/logo.scss`

Recommended usage:

```html
<bkw-logo color="accent"></bkw-logo>
<bkw-logo color="neutral"></bkw-logo>
```

### Buttons

- buttons should feel deliberate, clear, and brand-aligned
- emphasis should come from semantic action colors, not ornamental decoration
- primary actions should feel strong but not overly loud

### Cards and containers

- surfaces should stay clean, spacious, and easy to scan
- use spacing and typography to create hierarchy before adding visual effects
- rely on surface contrast and borders more than on heavy depth

### Inputs and forms

- form elements should feel neutral, clear, and trustworthy
- readability and contrast are more important than strong decoration
- states should be differentiated consistently through semantic token roles

### General component rule

- prefer existing design-system components over one-off implementations
- if a component exists in Storybook, reuse it before inventing a new visual variation

## 5. Layout Principles

Layout should feel spacious, ordered, and intentional. The system should use whitespace as a structural tool, not as leftover space.

Principles:

- keep layouts clean and readable
- support hierarchy through spacing, sizing, and alignment
- avoid cramped, overly dense compositions
- maintain consistent content widths and rhythm
- allow brand moments such as headings and hero sections to breathe

Implementation rules:

- use spacing tokens instead of ad hoc spacing values
- prefer consistent alignment and predictable block rhythm
- avoid generic dashboard clutter or decorative filler patterns
- let typography and whitespace carry much of the visual character

## Supplementary References

### Fonts in repository

- font declarations: `packages/core/src/styles/fonts.scss`
- local BKW Favorit files: `packages/core/src/assets/fonts/BKW Favorit/`
- local BKW Favorit Extended files: `packages/core/src/assets/fonts/BKW Favorit Extended/`

Preferred rule:

- use local bundled fonts when building or shipping the design system itself

### Hosted BKW Favorit fonts

Use the hosted files when the target integration should not bundle local font assets.

- [BKWXFavorit-Bold.woff2](https://static.bkw.ch/fonts/BKWXFavorit-Bold.woff2)
- [BKWXFavorit-BoldItalic.woff2](https://static.bkw.ch/fonts/BKWXFavorit-BoldItalic.woff2)
- [BKWXFavorit-Book.woff2](https://static.bkw.ch/fonts/BKWXFavorit-Book.woff2)
- [BKWXFavorit-BookItalic.woff2](https://static.bkw.ch/fonts/BKWXFavorit-BookItalic.woff2)
- [BKWXFavorit-Light.woff2](https://static.bkw.ch/fonts/BKWXFavorit-Light.woff2)
- [BKWXFavorit-LightItalic.woff2](https://static.bkw.ch/fonts/BKWXFavorit-LightItalic.woff2)
  
- [BKWXFavoritExtended-BoldItalic.woff2](https://static.bkw.ch/fonts/BKWXFavoritExtended-BoldItalic.woff2)
- [BKWXFavoritExtended-Bold.woff2](https://static.bkw.ch/fonts/BKWXFavoritExtended-Bold.woff2)
- [BKWXFavoritExtended-Medium.woff2](https://static.bkw.ch/fonts/BKWXFavoritExtended-Medium.woff2)
- [BKWXFavoritExtended-MediumItalic.woff2](https://static.bkw.ch/fonts/BKWXFavoritExtended-MediumItalic.woff2)
- [BKWXFavoritExtended-Light.woff2](https://static.bkw.ch/fonts/BKWXFavoritExtended-Light.woff2)
- [BKWXFavoritExtended-LightItalic.woff2](https://static.bkw.ch/fonts/BKWXFavoritExtended-LightItalic.woff2)

- [BKWXFavoritExpanded-Regular.woff2](https://static.bkw.ch/fonts/BKWXFavoritExpanded-Regular.woff2)

For each font, there is also a .woff version.

Reference snippet:

```css
@font-face {
  font-family: "BKW Favorit";
  font-style: normal;
  font-weight: 300;
  font-display: swap;
  src: url("https://static.bkw.ch/fonts/BKWXFavorit-Light.woff2")
    format("woff2");
}

@font-face {
  font-family: "BKW Favorit";
  font-style: italic;
  font-weight: 300;
  font-display: swap;
  src: url("https://static.bkw.ch/fonts/BKWXFavorit-LightItalic.woff2")
    format("woff2");
}

@font-face {
  font-family: "BKW Favorit";
  font-style: normal;
  font-weight: 350;
  font-display: swap;
  src: url("https://static.bkw.ch/fonts/BKWXFavorit-Book.woff2")
    format("woff2");
}

@font-face {
  font-family: "BKW Favorit";
  font-style: italic;
  font-weight: 350;
  font-display: swap;
  src: url("https://static.bkw.ch/fonts/BKWXFavorit-BookItalic.woff2")
    format("woff2");
}

@font-face {
  font-family: "BKW Favorit";
  font-style: normal;
  font-weight: 700;
  font-display: swap;
  src: url("https://static.bkw.ch/fonts/BKWXFavorit-Bold.woff2")
    format("woff2");
}

@font-face {
  font-family: "BKW Favorit";
  font-style: italic;
  font-weight: 700;
  font-display: swap;
  src: url("https://static.bkw.ch/fonts/BKWXFavorit-BoldItalic.woff2")
    format("woff2");
}
```

### Storybook references

Use these pages to validate how the current repo expresses the token system.

- Colors, core palette: [/?path=/story/design-tokens-colors--colors-core](/story/design-tokens-colors--colors-core)
- Colors, semantic roles: [?path=/story/design-tokens-colors--colors-semantic](/story/design-tokens-colors--colors-semantic)
- Spacing, core scale: [/?path=/story/design-tokens-spacing--spacing-core](/story/design-tokens-spacing--spacing-core)
- Spacing, semantic aliases: [/?path=/story/design-tokens-spacing--spacing-semantic](/story/design-tokens-spacing--spacing-semantic)
- Typography, core tokens: [/?path=/story/design-tokens-typography--typography-core](/story/design-tokens-typography--typography-core)
- Typography, semantic tokens: [/?path=/story/design-tokens-typography--typography-semantic](/story/design-tokens-typography--typography-semantic)
- Border tokens: [/?path=/story/design-tokens-border--border-tokens](/story/design-tokens-border--border-tokens)

## Agent Guidance

Prompt pattern:

> Use the BKW design brief in this repository. Reuse existing design-system components and semantic tokens. Keep the result clear, modern, restrained, and strongly brand-led. Avoid generic SaaS styling, hardcoded colors, and improvised typography.

Fallback defaults:

1. choose semantic tokens before raw palette values
2. choose existing design-system components before custom ones
3. choose whitespace and hierarchy before decoration
4. choose clarity and restraint before novelty
5. validate important brand choices against Figma before finalizing