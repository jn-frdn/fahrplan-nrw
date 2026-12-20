// Records live EFA answers into tests/fixtures (run: npx tsx scripts/record-fixtures.ts).
// Only public stops: Bielefeld Hbf, Jahnplatz, Koeln Hbf, Paderborn Hbf.
import { mkdir, writeFile } from 'node:fs/promises';
import { efaGet } from '../src/lib/efa/client';
import { berlinParts, parseEfaTime } from '../src/lib/efa/time';

const OUT = new URL('../tests/fixtures/', import.meta.url);
const HBF = 'de:05711:5500';
const DM = { type_dm: 'stop', mode: 'direct', useRealtime: '1', limit: '10' };

async function save(name: string, data: unknown) {
	const body = typeof data === 'object' && data !== null ? data : { value: data };
	await writeFile(
		new URL(`${name}.json`, OUT),
		JSON.stringify({ ...body, _recordedAt: new Date().toISOString() }, null, '\t') + '\n'
	);
	console.log('saved', name);
}

function trip(destination: string, mode: 'dep' | 'arr', date: string, time: string) {
	return efaGet('XML_TRIP_REQUEST2', {
		type_origin: 'any',
		name_origin: HBF,
		type_destination: 'any',
		name_destination: destination,
		itdDate: date,
		itdTime: time,
		itdTripDateTimeDepArr: mode,
		calcNumberOfTrips: '5',
		useRealtime: '1'
	});
}

await mkdir(OUT, { recursive: true });

await save(
	'stopfinder-jahnplatz',
	await efaGet('XML_STOPFINDER_REQUEST', { type_sf: 'any', name_sf: 'Jahnplatz' })
);
await save(
	'coord-bielefeld',
	await efaGet('XML_STOPFINDER_REQUEST', {
		type_sf: 'coord',
		name_sf: '8.5325:52.0293:WGS84[dd.ddddd]'
	})
);
const dm = (await efaGet('XML_DM_REQUEST', { ...DM, name_dm: HBF })) as {
	stopEvents?: {
		departureTimePlanned: string;
		location: { id: string };
		transportation: { id: string; properties: { tripCode: string | number } };
	}[];
};
await save('dm-bielefeld-hbf', dm);
await save('dm-koeln-hbf', await efaGet('XML_DM_REQUEST', { ...DM, name_dm: 'de:05315:11201' }));
await save('dm-unknown-stop', await efaGet('XML_DM_REQUEST', { ...DM, name_dm: 'de:00000:0' }));

const tomorrow = berlinParts(new Date(Date.now() + 24 * 3600_000)).date;
await save('trip-hbf-jahnplatz', await trip('Bielefeld, Jahnplatz', 'dep', tomorrow, '0900'));
await save('trip-hbf-paderborn-dep', await trip('de:05774:7000', 'dep', tomorrow, '0900'));
await save('trip-hbf-paderborn-arr', await trip('de:05774:7000', 'arr', tomorrow, '1200'));

const event = dm.stopEvents?.[0];
if (!event) throw new Error('departure monitor returned no event');
const { date, time } = berlinParts(parseEfaTime(event.departureTimePlanned)!);
await save(
	'stopseq-bielefeld-hbf',
	await efaGet('XML_STOPSEQCOORD_REQUEST', {
		line: event.transportation.id,
		stop: event.location.id,
		tripCode: String(event.transportation.properties.tripCode),
		date,
		time,
		tStOTType: 'all',
		useRealtime: '1'
	})
);

const info = (await efaGet('XML_ADDINFO_REQUEST', {})) as {
	infos?: { current?: unknown[]; affected?: { lines?: unknown[]; stops?: unknown[] } };
};
// Trimmed on purpose (the full answer is ~1 MB): 30 current infos, 30 affected lines and stops.
// Later tasks must not expect all entries.
await save('addinfo-trimmed', {
	...info,
	infos: {
		...info.infos,
		current: (info.infos?.current ?? []).slice(0, 30),
		affected: {
			lines: (info.infos?.affected?.lines ?? []).slice(0, 30),
			stops: (info.infos?.affected?.stops ?? []).slice(0, 30)
		}
	}
});
