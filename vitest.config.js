/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig( {
	test: {
		include: [
			'tests/**/*.js'
		],
		exclude: [
			...configDefaults.exclude,
			// Helpers of the tests, not tests.
			'tests/**/_utils/**'
		]
	}
} );
