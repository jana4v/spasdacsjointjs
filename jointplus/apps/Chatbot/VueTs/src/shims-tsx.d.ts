/*! JointJS+ v4.2.2 (2026-02-12) - HTML5 Diagramming Framework - TRIAL VERSION

Copyright (c) 2025 client IO

This Source Code Form is subject to the terms of the JointJS+ Trial
License, v. 2.0. If a copy of the JointJS+ Trial License was not
distributed with this file, You can obtain one at
https://www.jointjs.com/license or from the JointJS+ archive as was
distributed by client IO. See the LICENSE file.
*/

import type { VNode } from 'vue';
import type Vue from 'vue';

declare global {
  namespace JSX {

    interface Element extends VNode {}

    interface ElementClass extends Vue {}
    interface IntrinsicElements {
      [elem: string]: any;
    }
  }
}
