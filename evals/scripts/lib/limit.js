/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

/**
 * Returns a function that runs async tasks with at most `concurrency` of them at the same time.
 *
 * @param {number} concurrency
 * @returns {function(function(): Promise<*>): Promise<*>}
 */
export function createLimit( concurrency ) {
	const queue = [];
	let active = 0;

	function next() {
		if ( active >= concurrency || !queue.length ) {
			return;
		}

		const { task, resolve, reject } = queue.shift();

		active++;

		Promise.resolve()
			.then( task )
			.then( resolve, reject )
			.finally( () => {
				active--;
				next();
			} );
	}

	return task => new Promise( ( resolve, reject ) => {
		queue.push( { task, resolve, reject } );
		next();
	} );
}
