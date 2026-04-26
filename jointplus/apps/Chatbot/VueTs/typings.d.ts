/*! JointJS+ v4.2.2 (2026-02-12) - HTML5 Diagramming Framework - TRIAL VERSION

Copyright (c) 2025 client IO

This Source Code Form is subject to the terms of the JointJS+ Trial
License, v. 2.0. If a copy of the JointJS+ Trial License was not
distributed with this file, You can obtain one at
https://www.jointjs.com/license or from the JointJS+ archive as was
distributed by client IO. See the LICENSE file.
*/

// eslint-disable-next-line @typescript-eslint/no-unused-vars
import Vue from 'vue';

declare module 'vue/types/vue' {
    import type { EventBusService } from '/src/services/event-bus.service';

    interface Vue {
        $eventBusService: EventBusService;
    }
}
