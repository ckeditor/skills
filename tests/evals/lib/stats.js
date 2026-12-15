/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { describe, expect, it } from 'vitest';
import { fisherLower, median, wilson } from '../../../evals/scripts/lib/stats.js';

describe( 'evals/scripts/lib/stats', () => {
	describe( 'wilson()', () => {
		it( 'should give the interval of the spike for 5 of 5 runs', () => {
			const [ low, high ] = wilson( 5, 5 );

			expect( low ).to.be.closeTo( 0.57, 0.005 );
			expect( high ).to.equal( 1 );
		} );

		it( 'should give an interval that starts at 0 for 0 of 5 runs', () => {
			const [ low, high ] = wilson( 0, 5 );

			expect( low ).to.equal( 0 );
			expect( high ).to.be.closeTo( 0.43, 0.005 );
		} );

		it( 'should return null without runs', () => {
			expect( wilson( 0, 0 ) ).to.equal( null );
		} );
	} );

	describe( 'fisherLower()', () => {
		it( 'should give the p-values of the research for 5 runs', () => {
			expect( fisherLower( 0, 5, 5, 5 ) ).to.be.closeTo( 0.004, 0.0005 );
			expect( fisherLower( 1, 5, 5, 5 ) ).to.be.closeTo( 0.024, 0.0005 );
			expect( fisherLower( 2, 5, 5, 5 ) ).to.be.closeTo( 0.083, 0.0005 );
		} );

		it( 'should find a drop from 10/10 to 6/10 significant, and a drop to 7/10 not', () => {
			expect( fisherLower( 6, 10, 10, 10 ) ).to.be.closeTo( 0.043, 0.0005 );
			expect( fisherLower( 7, 10, 10, 10 ) ).to.be.above( 0.05 );
		} );

		it( 'should give 1 for the same pass rates', () => {
			expect( fisherLower( 10, 10, 10, 10 ) ).to.equal( 1 );
		} );

		it( 'should not find a drop when A is higher than B', () => {
			expect( fisherLower( 10, 10, 6, 10 ) ).to.be.above( 0.9 );
		} );

		it( 'should work with different numbers of runs', () => {
			expect( fisherLower( 3, 8, 10, 10 ) ).to.be.below( 0.05 );
		} );
	} );

	describe( 'median()', () => {
		it( 'should return the middle value or the mean of the two middle values', () => {
			expect( median( [ 3, 1, 2 ] ) ).to.equal( 2 );
			expect( median( [ 4, 1, 3, 2 ] ) ).to.equal( 2.5 );
		} );

		it( 'should return null without values', () => {
			expect( median( [] ) ).to.equal( null );
		} );
	} );
} );
