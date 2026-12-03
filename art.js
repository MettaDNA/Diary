// Monthly couple sketches and love notes (ported from the prototype).
import { html } from './vendor/preact-htm.js';

export const QUOTES = [
  'Every new year starts better with you in it.',
  'You are my favourite page in every diary.',
  "Come rain or shine, I'll share my umbrella.",
  'With you, everything blooms.',
  'My heart floats a little higher next to you.',
  'You are my sunshine, even on grey days.',
  'Summer is just an excuse to hold your hand longer.',
  'Home is wherever we walk barefoot together.',
  'Falling for you, again and again.',
  'You make ordinary days feel like magic.',
  'Grateful for you, every single day.',
  'All I want for Christmas is you (and a mince pie).'
];
export const ART = ['Snowflakes', 'Floating hearts', 'One umbrella for two', 'Spring flowers', 'A heart balloon', 'Summer sun', 'A red kite', 'Seaside waves', 'Falling leaves', 'A pumpkin', 'Two warm mugs', 'Santa hats in the snow'];

const R = '#D3261E';
const EXTRA = [
  html`<path d="M12 12v8M8 16h8M9 13l6 6M15 13l-6 6M106 8v8M102 12h8M103 9l6 6M109 9l-6 6M112 40v6M109 43h6"/>`,
  html`<path d="M16 14c-1-3-6-2-5 1 1 2 5 5 5 5s4-3 5-5c1-3-4-4-5-1zM104 10c-1-3-6-2-5 1 1 2 5 5 5 5s4-3 5-5c1-3-4-4-5-1zM110 40c-1-2-4-1-3 1 0 1 3 3 3 3s3-2 3-3c1-2-2-3-3-1z" fill=${R} stroke=${R}/>`,
  html`<path d="M26 16c10-14 62-14 72 0-6-3-12-3-18 0-6-3-12-3-18 0-6-3-12-3-18 0-6-3-12-3-18 0z"/><path d="M62 16v28" stroke=${R}/><path d="M18 26l-2 4M110 22l-2 4M114 34l-2 4M12 40l-2 4" stroke="#5B7FA6"/>`,
  html`<path d="M14 84V70M106 84V68M112 84V74M14 74c-4-2-4 2 0 0"/><circle cx="14" cy="67" r="3" fill=${R} stroke=${R}/><circle cx="106" cy="65" r="3" fill=${R} stroke=${R}/><circle cx="112" cy="71" r="2.5"/>`,
  html`<path d="M88 52c6-10 10-20 14-30"/><path d="M104 12c-3-6-12-4-10 3 1 5 10 11 10 11s9-6 10-11c2-7-7-9-10-3z" fill=${R} stroke=${R}/>`,
  html`<circle cx="106" cy="14" r="7"/><path d="M106 2v-1M106 27v-1M94 14h-1M119 14h-1M98 6l-1-1M115 23l-1-1M98 22l-1 1M115 5l-1 1" stroke=${R}/>`,
  html`<path d="M104 4l8 10-8 12-8-12z" fill=${R} stroke=${R}/><path d="M104 26c-4 8-8 16-16 26M100 34l-3-2M95 41l-3-1"/>`,
  html`<path d="M4 72c5-4 9 4 14 0s9 4 14 0M92 72c5-4 9 4 14 0s9 4 14 0" stroke="#5B7FA6"/><path d="M10 12c4 0 6 3 6 3M106 10c4 0 6 3 6 3"/>`,
  html`<path d="M12 14c4-4 9-2 8 3-4 3-9 1-8-3zM104 22c4-4 9-2 8 3-4 3-9 1-8-3zM106 54c4-4 9-2 8 3-4 3-9 1-8-3z" fill=${R} stroke=${R}/>`,
  html`<path d="M98 76c0-6 6-9 10-9s10 3 10 9-5 8-10 8-10-2-10-8zM108 67v-4l3-2M104 68c-2 4-2 12 0 15M112 68c2 4 2 12 0 15" stroke="#C25A1A"/><path d="M12 12c2-3 5-3 7 0-2 3-5 3-7 0z"/>`,
  html`<path d="M6 70h12v10a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4zM18 73c4 0 4 6 0 6M104 70h12v10a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4zM104 73c-4 0-4 6 0 6"/><path d="M10 66c-2-3 2-4 0-8M110 66c-2-3 2-4 0-8" stroke=${R}/>`,
  html`<path d="M33 22c2-10 12-14 22-6l-1 4c-6-2-14-1-21 2zM69 21c2-9 12-13 22-5l-1 4c-6-2-14-1-21 1z" fill=${R} stroke=${R}/><circle cx="56" cy="14" r="2.5" fill="#FFFFFF"/><circle cx="92" cy="14" r="2.5" fill="#FFFFFF"/><path d="M12 10v6M9 13h6M108 30v6M105 33h6M114 8v4M112 10h4"/>`
];

export function CoupleSketch({ month }) {
  return html`<svg width="124" height="90" viewBox="0 0 124 90" fill="none" stroke="#1F1E24" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label=${'Sketch of a couple holding hands: ' + ART[month]} style="flex-shrink:0">
    <path d="M6 84c10-2 18 1 28-1s20 2 30 0 22 1 30-1 16 1 24 0"/>
    <path d="M14 82l2-5M20 83l-1-4M104 83l2-4M110 82l-1-5"/>
    <circle cx="44" cy="31" r="11"/>
    <path d="M33 29c1-9 8-14 15-12 6 2 9 7 8 13M34 27c-3 4-3 9 0 14M54 26c3 4 3 10 0 15M36 22l-3-3M40 19l-1-4M46 18l1-4M51 20l3-3"/>
    <path d="M40 30v1M48 30v1M42 36c1.5 1.5 3.5 1.5 5 0"/>
    <path d="M44 42l-10 28h20z"/>
    <path d="M40 70v13M48 70v13"/>
    <circle cx="80" cy="31" r="11"/>
    <path d="M69 28c2-8 8-11 14-10 5 1 8 5 8 10M71 22l-2-4M76 19l0-5M82 18l2-5M88 21l3-3"/>
    <path d="M76 30v1M84 30v1M77 36c1.5 1.5 3.5 1.5 5 0"/>
    <path d="M72 42h16v26H72z"/>
    <path d="M76 68v15M84 68v15"/>
    <path d="M50 54c6 3 14 3 22 0"/>
    <path d="M62 23c-2-4-8-3-7 2 1 3 7 7 7 7s6-4 7-7c1-5-5-6-7-2z" fill=${R} stroke=${R}/>
    ${EXTRA[month]}
  </svg>`;
}
