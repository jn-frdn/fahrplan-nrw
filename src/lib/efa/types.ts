export interface Place {
	id: string;
	name: string;
	lat: number;
	lon: number;
	kind: 'stop' | 'address' | 'poi' | 'street' | 'coord' | 'other';
}

export interface NearbyStop {
	place: Place;
	metres: number;
	walkMinutes: number;
}

export interface Note {
	id: string;
	title: string;
	html: string;
	url?: string;
}

export type Mode = 'regional' | 'longDistance' | 'sbahn' | 'tram' | 'bus' | 'onDemand';

export interface TripOptions {
	modes: Record<Mode, boolean>;
	maxChanges: null | 0 | 1 | 2 | 3;
	changeSpeed: 'slow' | 'normal' | 'fast';
	prefer: 'fastest' | 'fewestChanges' | 'leastWalking';
	stepFree: boolean;
}

export interface Stop {
	id: string;
	/** The stop (not platform) ID for its departures board; absent for addresses and places. */
	stopId?: string;
	name: string;
	platform: string;
	lat?: number;
	lon?: number;
	arrPlanned?: Date;
	arrLive?: Date;
	depPlanned?: Date;
	depLive?: Date;
	cancelled: boolean;
}

export interface Leg {
	kind: 'ride' | 'walk' | 'stay' | 'none';
	mode: string;
	productClass: number;
	line: string;
	lineId: string;
	tripCode: string;
	direction: string;
	from: Stop;
	to: Stop;
	stops: Stop[];
	/** [lat, lon] pairs */
	path: [number, number][];
	/** The walk to the next ride's stop, when EFA gives one with this ride ([lat, lon]). */
	transferPath?: [number, number][];
	walkMetres?: number;
	notes: Note[];
	cancelled: boolean;
}

export interface Journey {
	legs: Leg[];
	interchanges: number;
}

export interface TripRequest {
	from: Place;
	to: Place;
	when: Date;
	mode: 'dep' | 'arr';
	options: TripOptions;
}
