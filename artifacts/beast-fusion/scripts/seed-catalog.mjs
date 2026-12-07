// Server/admin CLI only; never import into browser code.
import fs from 'node:fs';

const input = fs.readFileSync(new URL('../supabase/seeds/animals.txt', import.meta.url), 'utf8');
const byName = new Map();
let element;
for (const raw of input.split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  if (/^\[(Air|Water|Earth)\]$/.test(line)) { element = line.slice(1, -1); continue; }
  if (!element) throw new Error('Animal group is missing an element');
  for (const name of line.split('|').map(x => x.trim()).filter(Boolean)) {
    if (name.length < 2 || name.length > 80) throw new Error('Invalid animal name');
    byName.set(name.toLowerCase(), { name, element });
  }
}
if (byName.size < 1000) throw new Error(`Catalog needs 1000 unique names; found ${byName.size}`);
let animals = [...byName.values()].slice(0, 1000);
const required = ['Anglerfish', 'Cuttlefish', 'Giant Squid', 'Beluga Whale', 'Wolverine', 'Jellyfish',
  'Panda Bear', 'Chameleon', 'Lemur', 'Marmoset', 'Triceratops', 'Velociraptor', 'Brachiosaurus',
  'Megalodon', 'Calico Cat', 'German Shepherd', 'Pomsky'];
if (required.some(name => !animals.some(a => a.name === name))) throw new Error('A requested animal is missing');
if (!process.argv.includes('--curated')) {
  const cache = '/tmp/beast-animal-catalog-10000.json';
  if (fs.existsSync(cache)) {
    animals = JSON.parse(fs.readFileSync(cache, 'utf8'));
  } else {
    const names = new Set(animals.map(a => a.name.toLowerCase()));
    const scientificNames = new Set();
    const waterMammals = new Set(['Delphinidae','Phocoenidae','Balaenidae','Balaenopteridae','Monodontidae','Ziphiidae','Physeteridae','Kogiidae','Iniidae','Pontoporiidae','Lipotidae','Trichechidae','Dugongidae','Phocidae','Otariidae','Odobenidae','Castoridae','Hippopotamidae']);
    const flightlessBirds = new Set(['Struthionidae','Rheidae','Casuariidae','Apterygidae','Dinornithidae','Dromaiidae','Emeidae','Gastornithidae','Dromornithidae','Aptornithidae','Phorusrhacidae']);
    // Accepted species in the GBIF Backbone; common English names preferred.
    // The current backbone treats Squamata as a class; do not assume an old rank.
    async function parentKey(name) {
      const response = await fetch(`https://api.gbif.org/v1/species/match?name=${name}`, {signal:AbortSignal.timeout(30000)});
      if (!response.ok) throw new Error('Could not resolve animal taxonomy');
      const match = await response.json();
      if (match.matchType!=='EXACT' || match.canonicalName!==name || match.status!=='ACCEPTED') throw new Error(`Unexpected taxonomy for ${name}`);
      return match.usageKey;
    }
    const [squamata,gobies,cichlids] = await Promise.all(['Squamata','Gobiidae','Cichlidae'].map(parentKey));
    const groups = [
      { key:359, count:2000, element:'Earth' }, { key:squamata, kind:'reptile', count:1000, element:'Earth' },
      { key:131, count:700, element:'Water' }, { key:212, count:2600, element:'Air' },
      { key:gobies, count:1000, element:'Water' }, { key:cichlids, count:1000, element:'Water' }, { key:216, count:500, element:'Air' },
      { key:367, count:200, element:'Earth' },
    ];
    await Promise.all(groups.map(async group => {
      const url=`https://api.gbif.org/v1/species/search?highertaxon_key=${group.key}&rank=SPECIES&status=ACCEPTED&dataset_key=d7dddbf4-2cf0-4f39-9b2a-bb099caae36c&limit=0`;
      const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
      if (!response.ok || (await response.json()).count<group.count) throw new Error(`Insufficient source records for ${group.key}`);
    }));
    async function collect(group) {
      const entries = [];
      const partialCache=`/tmp/beast-animal-group-${group.key}-${group.count}.json`;
      if (fs.existsSync(partialCache)) {
        const cached=JSON.parse(fs.readFileSync(partialCache,'utf8'));
        if (cached.length===group.count && cached.every(a=>!names.has(a.name.toLowerCase()) && !scientificNames.has(a.scientific_name))) {
          for (const a of cached) { names.add(a.name.toLowerCase()); scientificNames.add(a.scientific_name); }
          return cached;
        }
      }
      for (let offset=0; entries.length<group.count; offset+=500) {
        const api = `https://api.gbif.org/v1/species/search?highertaxon_key=${group.key}&rank=SPECIES&status=ACCEPTED&dataset_key=d7dddbf4-2cf0-4f39-9b2a-bb099caae36c&limit=500&offset=${offset}`;
        const response = await fetch(api, { signal:AbortSignal.timeout(45000) });
        if (!response.ok) throw new Error(`Animal source failed (${response.status})`);
        const page = await response.json();
        for (const taxon of page.results ?? []) {
          if (taxon.kingdom!=='Animalia' || taxon.rank!=='SPECIES' || taxon.taxonomicStatus!=='ACCEPTED' || taxon.genus==='Homo' || scientificNames.has(taxon.canonicalName)) continue;
          const common = (taxon.vernacularNames ?? []).find(n => n.language==='eng')?.vernacularName;
          let name = (common || taxon.canonicalName || '').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
          if (name.length>80) name=taxon.canonicalName;
          if (!name || name.length<2 || name.length>80 || names.has(name.toLowerCase())) continue;
          let element=group.element;
          if (group.key===359) {
            if (taxon.order==='Chiroptera') element='Air';
            if (waterMammals.has(taxon.family)) element='Water';
            if (['Lutra','Lontra','Enhydra','Lutrogale','Pteronura','Hydrictis','Aonyx','Hydrochoerus','Ornithorhynchus','Chironectes','Potamogale','Micropotamogale'].includes(taxon.genus)) element='Water';
          }
          if (group.key===212) {
            if (taxon.family==='Spheniscidae') element='Water';
            if (taxon.canonicalName==='Pinguinus impennis' || taxon.family==='Hesperornithidae') element='Water';
            if (flightlessBirds.has(taxon.family) || taxon.canonicalName==='Strigops habroptilus' || taxon.canonicalName==='Raphus cucullatus') element='Earth';
          }
          if (group.kind==='reptile') {
            if (taxon.order==='Pterosauria') element='Air';
            if (['Mosasauridae','Plesiosauridae','Elasmosauridae','Pliosauridae','Ichthyosauridae'].includes(taxon.family) || /\b(sea snake|sea turtle|marine iguana|crocodile|alligator|caiman|terrapin)\b/i.test(name)) element='Water';
          }
          if (group.key===216 && (taxon.family==='Formicidae' || ['Siphonaptera','Phthiraptera','Zygentoma','Archaeognatha','Blattodea','Dermaptera','Phasmatodea'].includes(taxon.order))) element='Earth';
          names.add(name.toLowerCase()); scientificNames.add(taxon.canonicalName);
          entries.push({name,element,scientific_name:taxon.canonicalName,source_url:`https://www.gbif.org/species/${taxon.key}`});
          if (entries.length===group.count) break;
        }
        if (page.endOfRecords && entries.length<group.count) throw new Error(`Insufficient distinct accepted species in group ${group.key}`);
      }
      fs.writeFileSync(partialCache,JSON.stringify(entries));
      return entries;
    }
    // Keep shared name sets deterministic and avoid duplicate common names across classes.
    for (const group of groups) animals.push(...await collect(group));
    if (animals.length!==10000) throw new Error('Expanded catalog must have exactly 10000 animals');
    fs.writeFileSync(cache, JSON.stringify(animals));
  }
  if (animals.length!==10000 || new Set(animals.map(a=>a.name.toLowerCase())).size!==10000 || required.some(n=>!animals.some(a=>a.name===n))) throw new Error('Invalid expanded animal cache');
}
if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(animals));
} else if (process.argv.includes('--validate')) {
  console.log({ unique: animals.length, elements: Object.fromEntries(['Air', 'Water', 'Earth'].map(e => [e, animals.filter(a => a.element === e).length])), requestedAnimalsIncluded: true });
} else {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Server-side Supabase URL and service-role secret are required');
  const response = await fetch(`${url}/rest/v1/rpc/bf_seed_animal_catalog`, {
    method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_items: animals }),
  });
  if (!response.ok) throw new Error(`Catalog installation failed (${response.status}); apply migrations 005 and 006 first`);
  console.log('Catalog installed:', await response.json());
}
