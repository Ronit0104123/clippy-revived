const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The mascot: a bent-wire paperclip with a single accent "spark".
 * Original artwork drawn for this project; it intentionally has no face.
 */
export function mascot(size = 32): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const wire = document.createElementNS(SVG_NS, 'path');
  wire.setAttribute(
    'd',
    'M11 10v12.5a5 5 0 0 0 10 0V8.5a3.5 3.5 0 0 0-7 0V21a1.5 1.5 0 0 0 3 0V11',
  );
  wire.setAttribute('fill', 'none');
  wire.setAttribute('stroke', 'currentColor');
  wire.setAttribute('stroke-width', '2');
  wire.setAttribute('stroke-linecap', 'round');
  wire.setAttribute('stroke-linejoin', 'round');

  const spark = document.createElementNS(SVG_NS, 'circle');
  spark.setAttribute('cx', '25');
  spark.setAttribute('cy', '7');
  spark.setAttribute('r', '2.5');
  spark.setAttribute('class', 'mascot-spark');
  spark.setAttribute('fill', 'var(--accent, #0f766e)');

  svg.append(wire, spark);
  return svg;
}
