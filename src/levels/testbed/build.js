// Testbed level geometry: everything comes from the layout (world/layout/build.js). Hand-built set pieces would go after it.
import LAYOUT from './layout.json';
import { buildLayout } from '../../world/layout/build.js';

export function build() {
  buildLayout(LAYOUT);
}
