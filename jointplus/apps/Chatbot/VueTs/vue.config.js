/*! JointJS+ v4.2.2 (2026-02-12) - HTML5 Diagramming Framework - TRIAL VERSION

Copyright (c) 2025 client IO

This Source Code Form is subject to the terms of the JointJS+ Trial
License, v. 2.0. If a copy of the JointJS+ Trial License was not
distributed with this file, You can obtain one at
https://www.jointjs.com/license or from the JointJS+ archive as was
distributed by client IO. See the LICENSE file.
*/

const path = require('path');
process.env.VUE_CLI_TEST = false;

module.exports = {
    configureWebpack: {
        resolve: {
            extensions: ['.scss'],
            alias: {
                'src': path.resolve('src'),
            },
        },
    },
    chainWebpack: config => {
        const tsRule = config.module.rule('ts');
        // change transpileOnly flag to get access to the namespaces
        tsRule
            .use('ts-loader')
            .loader('ts-loader')
            .tap(options => {
                return {
                    ...options,
                    transpileOnly: false
                };
            });
    }
};
