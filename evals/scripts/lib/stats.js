/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

const Z_95 = 1.959963984540054;

/**
 * Returns the 95% Wilson interval of a pass rate.
 *
 * @param {number} passed
 * @param {number} total
 * @returns {[number, number]|null} `null` without runs.
 */
export function wilson( passed, total ) {
	if ( !total ) {
		return null;
	}

	const share = passed / total;
	const denominator = 1 + Z_95 ** 2 / total;
	const center = ( share + Z_95 ** 2 / ( 2 * total ) ) / denominator;
	const margin = Z_95 / denominator * Math.sqrt( share * ( 1 - share ) / total + Z_95 ** 2 / ( 4 * total ** 2 ) );

	return [ Math.max( 0, center - margin ), Math.min( 1, center + margin ) ];
}

/**
 * Returns the p-value of the one-sided Fisher exact test for the hypothesis that the pass rate of A is lower than the
 * pass rate of B. The direction is fixed before the test, so a higher pass rate of A gives a p-value near 1.
 *
 * @param {number} passedA
 * @param {number} totalA
 * @param {number} passedB
 * @param {number} totalB
 * @returns {number}
 */
export function fisherLower( passedA, totalA, passedB, totalB ) {
	const passed = passedA + passedB;
	let sum = 0;

	for ( let k = 0; k <= passedA; k++ ) {
		if ( passed - k >= 0 && passed - k <= totalB ) {
			sum += combinations( totalA, k ) * combinations( totalB, passed - k );
		}
	}

	return Math.min( 1, sum / combinations( totalA + totalB, passed ) );
}

/**
 * @param {Array<number>} values
 * @returns {number|null} `null` without values.
 */
export function median( values ) {
	if ( !values.length ) {
		return null;
	}

	const sorted = [ ...values ].sort( ( a, b ) => a - b );
	const middle = Math.floor( sorted.length / 2 );

	return sorted.length % 2 ? sorted[ middle ] : ( sorted[ middle - 1 ] + sorted[ middle ] ) / 2;
}

function combinations( n, k ) {
	let result = 1;

	for ( let i = 1; i <= k; i++ ) {
		result = result * ( n - k + i ) / i;
	}

	return result;
}
