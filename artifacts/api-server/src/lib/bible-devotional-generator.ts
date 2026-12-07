import { randomInt } from 'node:crypto';
import { bibleBookIndex, getBibleChapter, randomBibleReference } from './bible-content';
import type { PublishedDevotionalStyleExample } from './published-devotional-examples';

const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

export const HISTORICAL_ANCHORS = [
  {
    figure: 'Harriet Tubman',
    event: 'Her Underground Railroad missions',
    fact: 'The U.S. National Park Service records that Tubman escaped in 1849 and returned about 13 times over the next decade to rescue family and friends; she also guided about 70 people who made their own way to freedom. During the Civil War, she served as a spy, scout, nurse, and cook.',
    source_name: 'National Park Service',
    source_url: 'https://www.nps.gov/people/harriet-tubman.htm',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Martin Luther King Jr.',
    event: 'The Letter from Birmingham Jail',
    fact: 'The National Park Service records that King wrote the letter on April 16, 1963, after being arrested during Birmingham’s nonviolent campaign against segregation. He answered local white religious leaders who criticized the protests, explaining why the campaign could not simply wait.',
    source_name: 'National Park Service',
    source_url: 'https://www.nps.gov/places/-letter-from-birmingham-jail.htm',
    faith_context: 'The National Park Service records that King ministered at Ebenezer Baptist Church and that the church hosted civil-rights organizations, including the Southern Christian Leadership Conference. This supports a direct church-and-ministry connection to his public work.',
    faith_source_name: 'National Park Service',
    faith_source_url: 'https://www.nps.gov/articles/kingmemorial.htm',
  },
  {
    figure: 'Desmond Tutu',
    event: 'His nonviolent opposition to apartheid',
    fact: 'The Nobel Prize organization states that Tutu received the 1984 Nobel Peace Prize for his role as a unifying leader in the nonviolent campaign to end apartheid. The National Park Service records that, as an Anglican cleric, he supported an economic boycott after police killed young protesters in Soweto.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/1984/tutu/facts/',
    faith_context: 'The National Park Service identifies Tutu as an Anglican cleric and describes how he used church leadership in opposition to apartheid. His Christian vocation is directly documented; do not simplify his life or South African history into an easy victory story.',
    faith_source_name: 'National Park Service',
    faith_source_url: 'https://www.nps.gov/features/malu/feat0002/wof/Desmond_Tutu.htm',
  },
  {
    figure: 'The British Parliament',
    event: 'Debate on the Slave Trade Abolition Bill',
    fact: 'The official Historic Hansard record documents a House of Commons debate on amendments to the Slave Trade Abolition Bill on March 9, 1807.',
    source_name: 'UK Parliament · Historic Hansard',
    source_url: 'https://api.parliament.uk/historic-hansard/commons/1807/mar/09/slave-trade-abolition-bill',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Frederick Douglass',
    event: 'His escape from slavery and the publication of his Narrative',
    fact: 'The Library of Congress records that Douglass escaped slavery in 1838 by traveling to New York in a sailor’s disguise; his first autobiography was published in 1845.',
    source_name: 'Library of Congress',
    source_url: 'https://www.loc.gov/exhibits/civil-war-in-america/biographies/frederick-douglass.html',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Nelson Mandela',
    event: 'His release from prison in 1990',
    fact: 'The Nelson Mandela Foundation records that Mandela was released unconditionally on February 11, 1990, after 27 years in prison, during a period when peaceful negotiations toward ending apartheid were becoming possible.',
    source_name: 'Nelson Mandela Foundation',
    source_url: 'https://www.nelsonmandela.org/news/entry/nelson-mandelas-release-from-prison-33-years-on',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'William Wilberforce',
    event: 'His Christian faith and the campaign to abolish the British slave trade',
    fact: 'Hull History Centre records that Wilberforce’s conversion to Evangelical Christianity began in 1785. Encouraged by former slave trader and Anglican priest John Newton to remain in public life, he led a parliamentary campaign; the 1807 Act abolished the British slave trade. In 1833, he learned that a bill to free enslaved people in British colonies had passed its second reading shortly before he died.',
    source_name: 'Hull History Centre',
    source_url: 'https://www.hullhistorycentre.org.uk/research/research-guides/william-wilberforce.aspx',
    faith_context: 'The Hull History Centre documents Wilberforce’s conversion, Newton’s counsel, his place among evangelical Christians at Clapham, and how he brought the campaign against the slave trade into Parliament. It also notes his later political positions were not uniformly compassionate; avoid portraying him as flawless.',
    faith_source_name: 'Hull History Centre',
    faith_source_url: 'https://www.hullhistorycentre.org.uk/research/research-guides/william-wilberforce.aspx',
  },
  {
    figure: 'Dietrich Bonhoeffer',
    event: 'The Confessing Church and resistance to Nazi rule',
    fact: 'The United States Holocaust Memorial Museum records that Bonhoeffer was a German pastor and theologian who opposed Nazism, joined the Confessing Church, and had ties to the July 20, 1944 plot to overthrow Hitler. The Nazis executed him at Flossenbürg concentration camp on April 9, 1945.',
    source_name: 'United States Holocaust Memorial Museum',
    source_url: 'https://encyclopedia.ushmm.org/content/en/article/dietrich-bonhoeffer',
    faith_context: 'The museum documents Bonhoeffer’s theology and pastoral work, while also noting that many church leaders remained silent about the persecution of Jews. Present his resistance honestly, without implying the church as a whole opposed Nazism or erasing the Holocaust’s victims.',
    faith_source_name: 'United States Holocaust Memorial Museum',
    faith_source_url: 'https://encyclopedia.ushmm.org/content/en/article/dietrich-bonhoeffer',
  },
  {
    figure: 'Wangari Maathai',
    event: 'The Green Belt Movement',
    fact: 'The Nobel Prize records that Maathai began the Green Belt Movement in 1977 and became the first African woman to receive the Nobel Peace Prize. The movement connected tree planting with sustainable development, democracy, and peace in Kenya.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/2004/maathai/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Malala Yousafzai',
    event: 'Her campaign for girls’ education in Pakistan',
    fact: 'The Nobel Prize records that, after the Taliban took control of the Swat Valley in 2008 and girls’ schools were burned, Yousafzai kept a diary about events there that BBC Urdu published in 2009. She received the 2014 Nobel Peace Prize for her work for every child’s right to education.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/2014/yousafzai/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Leymah Gbowee',
    event: 'The Liberian women’s peace movement',
    fact: 'The Nobel Prize identifies Gbowee as a Liberian peace activist and women’s-rights advocate. Her organizing helped bring women into public pressure for peace during Liberia’s civil war; she shared the 2011 Nobel Peace Prize for nonviolent work for women’s safety and participation in peace-building.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/2011/gbowee/facts/',
    faith_context: 'Nobel materials describe a movement that brought together Liberian women across religious communities. Do not present the movement as exclusively Christian or reduce its work to a single faith tradition.',
    faith_source_name: 'Nobel Prize',
    faith_source_url: 'https://www.nobelprize.org/prizes/peace/2011/gbowee/biographical/',
  },
  {
    figure: 'Tawakkol Karman',
    event: 'Her nonviolent campaign for women’s rights and democracy in Yemen',
    fact: 'The Nobel Prize describes Karman as a journalist and human-rights activist who played a leading role in the nonviolent struggle for women’s rights, democracy, and peace in Yemen. She shared the 2011 Nobel Peace Prize for work supporting women’s participation in peace-building.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/2011/karman/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Shirin Ebadi',
    event: 'Her legal advocacy for human rights in Iran',
    fact: 'The Nobel Prize records that Ebadi was a lawyer and human-rights advocate who worked to strengthen the legal rights of women and children in Iran. She received the 2003 Nobel Peace Prize for efforts for democracy and human rights, with particular attention to women and children.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/2003/ebadi/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Rigoberta Menchú Tum',
    event: 'Her advocacy for Indigenous peoples in Guatemala',
    fact: 'The Nobel Prize records that Menchú Tum, a K’iche’ Maya woman from Guatemala, worked for social justice and the rights of Indigenous peoples. She received the 1992 Nobel Peace Prize for her work for social justice and ethno-cultural reconciliation based on respect for Indigenous peoples’ rights.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/1992/menchu/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Jane Addams',
    event: 'Hull House and her peace work',
    fact: 'The Nobel Prize records that Addams co-founded Chicago’s Hull House, which offered educational and social services to working-class immigrant communities. She received the 1931 Nobel Peace Prize for her social work and efforts to promote peace.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/1931/addams/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Kailash Satyarthi',
    event: 'The movement against child labor',
    fact: 'The Nobel Prize records that Satyarthi campaigned against child labor and for children’s right to education. He shared the 2014 Nobel Peace Prize for his struggle against the suppression of children and young people and for every child’s right to education.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/2014/satyarthi/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Marie Curie',
    event: 'Her pioneering research on radioactivity',
    fact: 'The Nobel Prize records that Curie shared the 1903 Nobel Prize in Physics for research on radiation phenomena and received the 1911 Nobel Prize in Chemistry for discovering radium and polonium and isolating radium. She was the first woman to receive a Nobel Prize.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/physics/1903/marie-curie/facts/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Albert Schweitzer',
    event: 'His medical work in Lambaréné',
    fact: 'The Nobel Prize records that Schweitzer established a hospital at Lambaréné in what is now Gabon and was awarded the 1952 Nobel Peace Prize for his work for the brotherhood of nations. Describe his medical service in its documented context rather than treating his life as flawless.',
    source_name: 'Nobel Prize',
    source_url: 'https://www.nobelprize.org/prizes/peace/1952/schweitzer/facts/',
    faith_context: 'Schweitzer was a theologian as well as a physician and musician. The Nobel biography documents his theological work; use this only as historical context, not as proof of a devotional claim.',
    faith_source_name: 'Nobel Prize',
    faith_source_url: 'https://www.nobelprize.org/prizes/peace/1952/schweitzer/biographical/',
  },
  {
    figure: 'Katherine Johnson',
    event: 'Her calculations for NASA’s early spaceflights',
    fact: 'NASA records that Johnson calculated trajectories and spacecraft-control data during her career at NACA and NASA. Before John Glenn’s 1962 orbital flight, Glenn asked that Johnson verify the electronic computer’s calculations, illustrating the importance of mathematical expertise in the mission.',
    source_name: 'NASA',
    source_url: 'https://www.nasa.gov/people-of-nasa/katherine-g-johnson/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Ada Lovelace',
    event: 'Her notes on Charles Babbage’s Analytical Engine',
    fact: 'The Science Museum Group describes Lovelace’s 1843 notes on the proposed Analytical Engine, including a method for calculating Bernoulli numbers. Her notes also considered that a general-purpose machine could manipulate symbols beyond numerical calculation, though the engine itself was never completed in her lifetime.',
    source_name: 'Science Museum Group',
    source_url: 'https://www.sciencemuseum.org.uk/objects-and-stories/ada-lovelace-computer-programming-visionary',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Sophie Scholl',
    event: 'The White Rose resistance leaflets',
    fact: 'The German Resistance Memorial Center documents that Sophie Scholl and other White Rose members distributed leaflets opposing Nazi rule and its crimes. Scholl and her brother Hans were arrested after distributing leaflets at the University of Munich and were executed in 1943.',
    source_name: 'German Resistance Memorial Center',
    source_url: 'https://www.gdw-berlin.de/en/recess/biographies/biographie/view-bio/sophie-scholl/',
    faith_context: 'The White Rose included Christian students and drew on moral and religious arguments, but its members’ beliefs and words should be described only where the source documents them.',
    faith_source_name: 'German Resistance Memorial Center',
    faith_source_url: 'https://www.gdw-berlin.de/en/recess/biographies/biographie/view-bio/sophie-scholl/',
  },
  {
    figure: 'Chiune Sugihara',
    event: 'The transit visas he issued to Jewish refugees',
    fact: 'The United States Holocaust Memorial Museum records that Sugihara, a Japanese consul in Kovno, Lithuania, issued transit visas in 1940 to Jewish refugees fleeing Nazi persecution. The museum documents that he continued issuing visas to people who lacked some required travel documents.',
    source_name: 'United States Holocaust Memorial Museum',
    source_url: 'https://encyclopedia.ushmm.org/content/en/article/chiune-sempo-sugihara',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Mansa Musa',
    event: 'His 14th-century pilgrimage and Mali’s scholarly centers',
    fact: 'National Geographic describes Mansa Musa as ruler of the Mali Empire and records that his pilgrimage to Mecca brought attention to West Africa. The same account notes Timbuktu’s schools and libraries; avoid repeating the unreliable claim that he was definitively history’s richest person.',
    source_name: 'National Geographic',
    source_url: 'https://education.nationalgeographic.org/resource/mansa-musa-musa-i-mali/',
    faith_context: 'Musa was a Muslim ruler and his pilgrimage was an Islamic religious journey. The historical parallel may discuss faith and public responsibility without equating Islamic belief with Christian doctrine.',
    faith_source_name: 'National Geographic',
    faith_source_url: 'https://education.nationalgeographic.org/resource/mansa-musa-musa-i-mali/',
  },
  {
    figure: 'Zheng He',
    event: 'The Ming dynasty’s maritime voyages',
    fact: 'The Metropolitan Museum of Art’s Heilbrunn Timeline documents Zheng He’s seven state-sponsored voyages across the Indian Ocean between 1405 and 1433. The fleets visited ports in Southeast Asia, South Asia, the Arabian Peninsula, and East Africa, joining diplomacy and trade across a wide maritime network.',
    source_name: 'The Metropolitan Museum of Art',
    source_url: 'https://www.metmuseum.org/toah/hd/zheng/hd_zheng.htm',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'The scholars and manuscript guardians of Timbuktu',
    event: 'The preservation of Timbuktu’s manuscript libraries',
    fact: 'UNESCO describes Timbuktu as a major intellectual and spiritual center in the 15th and 16th centuries, with schools, mosques, and manuscript collections. UNESCO also records that local communities and cultural workers helped protect and restore manuscripts and historic buildings after deliberate destruction during the 2012–2013 conflict.',
    source_name: 'UNESCO World Heritage Centre',
    source_url: 'https://whc.unesco.org/en/story-timbuktu',
    faith_context: 'The manuscripts and schools reflect Islamic scholarship. Keep that context specific and do not present the tradition as Christian or collapse the distinct beliefs into a generic religious story.',
    faith_source_name: 'UNESCO World Heritage Centre',
    faith_source_url: 'https://whc.unesco.org/en/list/119/',
  },
  {
    figure: 'The builders of Great Zimbabwe',
    event: 'The stone city that became a center of regional trade',
    fact: 'UNESCO dates Great Zimbabwe’s main occupation from the 11th to the 15th centuries and identifies it as the capital of a major Shona civilization. Its stone architecture and trade links with the coast are evidence of a complex society whose history should not be reduced to outside influence.',
    source_name: 'UNESCO World Heritage Centre',
    source_url: 'https://whc.unesco.org/en/list/364/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'The Haitian Revolution',
    event: 'The revolution that founded an independent Haiti',
    fact: 'The Haitian Revolution began in 1791 in the French colony of Saint-Domingue and culminated in Haiti’s independence in 1804. Enslaved and free Black people, along with other groups, shaped a complex struggle against slavery and colonial rule; do not simplify its political and human costs.',
    source_name: 'Encyclopaedia Britannica',
    source_url: 'https://www.britannica.com/event/Haitian-Revolution',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'The 1965 Freedom Ride in New South Wales',
    event: 'Student Action for Aborigines’ bus journey',
    fact: 'The New South Wales Government records that university students traveled through country towns in February 1965 to draw attention to discrimination faced by Aboriginal people. The ride brought national attention to racism and helped spur future activism; describe the First Nations communities and their continuing history with care.',
    source_name: 'NSW Government · Environment and Heritage',
    source_url: 'https://www.environment.nsw.gov.au/topics/heritage/blue-plaques/1965-freedom-ride',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'The Apollo 13 crew and mission-control teams',
    event: 'The 1970 mission’s emergency return to Earth',
    fact: 'NASA records that an oxygen-tank failure damaged Apollo 13’s service module and forced the crew to abandon its planned lunar landing. Astronauts and mission-control teams worked together to return the crew safely to Earth, using the lunar module as a lifeboat.',
    source_name: 'NASA',
    source_url: 'https://www.nasa.gov/missions/apollo/apollo-13/',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'The Apollo 11 mission team',
    event: 'The first human landing on the Moon',
    fact: 'NASA records that Apollo 11 landed on the Moon on July 20, 1969, and that Neil Armstrong and Buzz Aldrin became the first humans to walk on its surface. The astronauts returned safely to Earth on July 24 after a mission involving thousands of people across the space program.',
    source_name: 'NASA',
    source_url: 'https://www.nasa.gov/specials/apollo50th/missions.html',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'Rosa Parks and the Montgomery bus boycotters',
    event: 'The Montgomery Bus Boycott',
    fact: 'The National Park Service records that Parks’ arrest on December 1, 1955, helped launch a boycott of Montgomery’s segregated buses. Black residents sustained the protest for more than a year; the city desegregated its buses after the courts ruled segregation unconstitutional.',
    source_name: 'National Park Service',
    source_url: 'https://www.nps.gov/articles/montgomery-bus-boycott.htm',
    faith_context: 'The National Park Service documents the role of Black churches and ministers in organizing and sustaining the boycott. Do not portray the movement as free of disagreement or personal risk.',
    faith_source_name: 'National Park Service',
    faith_source_url: 'https://www.nps.gov/articles/montgomery-bus-boycott.htm',
  },
  {
    figure: 'Japanese American families incarcerated during World War II',
    event: 'The forced removal and incarceration that followed Executive Order 9066',
    fact: 'The U.S. National Archives records that Executive Order 9066, issued in February 1942, enabled the forced removal and incarceration of Japanese Americans during World War II. Present this as a grave injustice and consider the lasting human consequences; do not frame the injustice as a redemptive necessity.',
    source_name: 'U.S. National Archives',
    source_url: 'https://www.archives.gov/education/lessons/japanese-relocation',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'The Berlin Airlift crews and relief workers',
    event: 'The 1948–1949 airlift supplying West Berlin',
    fact: 'The Allied Museum records that the Soviet blockade cut off land access to West Berlin in 1948. Western powers organized an airlift that supplied the city for nearly a year; the blockade ended in May 1949, and flights continued for several more months.',
    source_name: 'Allied Museum, Berlin',
    source_url: 'https://www.alliiertenmuseum.de/en/thema/the-berlin-airlift-1948-49',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
  {
    figure: 'The Great Migration',
    event: 'The movement of Black Americans from the rural South to cities across the country',
    fact: 'The Library of Congress describes the Great Migration as the movement of millions of African Americans from the rural South to cities in the North, Midwest, and West across several decades. People sought safety, work, education, and greater freedom, while encountering new forms of discrimination in their destinations.',
    source_name: 'Library of Congress',
    source_url: 'https://www.loc.gov/exhibits/african/afam009.html',
    faith_context: null,
    faith_source_name: null,
    faith_source_url: null,
  },
] as const;

const RECENT_HISTORY_LIMIT = 16;
const recentHistoricalFigures: string[] = [];

function chooseHistoricalAnchor(pick: (max: number) => number) {
  const recent = new Set(recentHistoricalFigures);
  const available = HISTORICAL_ANCHORS.filter(anchor => !recent.has(anchor.figure));
  const pool = available.length ? available : HISTORICAL_ANCHORS;
  const selected = pool[pick(pool.length)]!;
  recentHistoricalFigures.push(selected.figure);
  if (recentHistoricalFigures.length > RECENT_HISTORY_LIMIT) recentHistoricalFigures.shift();
  return selected;
}

export type GeneratedBibleDevotional = {
  title: string;
  parallel_title: string;
  verse: {
    reference: string;
    text: string;
    translation: string;
    source_url: string;
    copyright_notice: string;
  };
  history: (typeof HISTORICAL_ANCHORS)[number];
  historical_connection: string;
  reflection: string;
  gospel_resolution_title: string;
  gospel_resolution: string;
  self_examination: string;
  surrender: string;
  prayer: string;
};

type GeneratorOptions = {
  accountId: string;
  apiToken: string;
  styleExamples: PublishedDevotionalStyleExample[];
  fetchImpl?: typeof fetch;
  pick?: (max: number) => number;
};

function requiredText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throw new Error(`Cloudflare returned an invalid ${field}.`);
  const text = value.trim();
  if (!text || text.length > maxLength) throw new Error(`Cloudflare returned an invalid ${field}.`);
  return text;
}

function finalizePrayer(value: unknown): string {
  const prayer = requiredText(value, 'prayer', 1200);
  const ending = prayer.replace(/[\s.,!?;:…'"’”)\]»—–-]+$/u, '');
  if (/\bamen$/i.test(ending)) return `${ending.replace(/amen$/i, 'Amen')}.`;
  return `${ending} Amen.`;
}

function parseGeneratedContent(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(text);
  } catch {
    // Some model responses contain every devotional section but stop before the
    // final JSON quote/brace. Recover only this end-of-response case; other
    // malformed output still fails closed.
    for (const suffix of ['"}', '"}}', '}']) {
      try {
        return JSON.parse(`${text}${suffix}`);
      } catch {
        // Try the next minimal closure.
      }
    }
    throw new Error(`Cloudflare returned malformed devotional JSON (${text.length} characters).`);
  }
}

export async function generateBibleDevotional({
  accountId,
  apiToken,
  styleExamples,
  fetchImpl = fetch,
  pick = randomInt,
}: GeneratorOptions): Promise<GeneratedBibleDevotional> {
  if (!/^[a-f0-9]{32}$/i.test(accountId) || !apiToken) {
    throw new Error('Cloudflare AI is not configured on the server.');
  }
  if (!styleExamples.length) throw new Error('Published devotional examples are required.');

  const reference = randomBibleReference('verse', pick, 'NIV');
  const chapter = getBibleChapter(reference.book_id, reference.chapter, 'NIV');
  const verse = chapter?.verses.find(row => row.verse === reference.verse);
  const book = bibleBookIndex.find(row => row.id === reference.book_id);
  if (!chapter || !verse || !book || reference.verse == null) {
    throw new Error('The NIV verse could not be loaded.');
  }

  const history = chooseHistoricalAnchor(pick);
  const verseReference = `${book.name} ${reference.chapter}:${reference.verse}`;
  const prompt = {
    verse: { reference: verseReference, text: verse.text, translation: chapter.translation },
    historical_account: history,
    published_devotional_style_examples: styleExamples.slice(0, 3).map(example => ({
      title: example.title.slice(0, 160),
      body: example.body.slice(0, 1_200),
    })),
  };
  const schema = {
    type: 'object',
    properties: {
      title: { type: 'string', minLength: 3 },
      parallel_title: { type: 'string', minLength: 12 },
      historical_connection: { type: 'string', minLength: 600 },
      reflection: { type: 'string', minLength: 1400 },
      gospel_resolution_title: { type: 'string', minLength: 12 },
      gospel_resolution: { type: 'string', minLength: 500 },
      self_examination: { type: 'string', minLength: 80 },
      surrender: { type: 'string', minLength: 80 },
      prayer: { type: 'string', minLength: 400 },
    },
    required: [
      'title', 'parallel_title', 'historical_connection', 'reflection',
      'gospel_resolution_title', 'gospel_resolution', 'self_examination', 'surrender', 'prayer',
    ],
  };

  let response: Response;
  try {
    response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            {
              role: 'system',
              content: [
                'Write an original, structured, in-depth Christian devotional for the Beast Fusion Bible Hub. Aim for 600–750 words of devotional prose, excluding the Scripture text and source citations. Make it spiritually stirring, hope-filled, invigorating, reverent, intellectually grounded, honest, and centered on God’s character and grace—not theatrical, generic, formulaic, or driven by human striving.',
                'Return plain text values in the requested JSON fields. Do not use Markdown, bold, italics, underlining, numbered lists, or headings inside the field values; the app displays the section headings. The exact server-selected NIV verse is displayed in the separate Scripture Reading section. Never alter, paraphrase, or reproduce its text in your generated prose.',
                'Use the supplied historical account and its sources. Explain the event’s documented human stakes vividly but without fluff. Do not invent details, dates, quotations, motives, or beliefs, and do not imply that the Bible passage predicted or caused the event. Where the account documents Christian faith or ministry, make that connection specific and nuanced. Otherwise connect through a biblical theme without assuming the figure’s religion. History illustrates a theme; it does not prove Scripture.',
                'Read the verse in its literary and historical context. Interpret meaningful wording carefully, avoid turning a passage into a universal promise or reducing a difficult text to a slogan, and do not force an Old Testament prophecy or typology where the text does not support it.',
                'When relevant, explain a Hebrew or Greek word only if the meaning is accurate and genuinely clarifies the passage. Do not invent roots, Strong’s numbers, scholarly claims, quotations, or consensus.',
                'Vary the focus, opening, imagery, and emotional register across generations. Avoid sermon clichés, repeated templates, saying the same takeaway twice, political campaigning, shame, prosperity promises, and claiming suffering proves weak faith. Never use the phrases “we tell ourselves” or “we say to ourselves”; describe the specific rationalization directly. Do not use a section called “The Turning Point.” Invite a sincere response without pressure.',
                'Follow the exact section order shown by the JSON fields: a concise title; Scripture Reading (the app supplies the exact NIV text); The Real-Life Parallel with a short, thematic subtitle and the supplied named event; Devotional Reflection; a distinct, thematic Gospel-resolution subtitle; Questions for Reflection & Prayer with Self-Examination and Surrender; then Closing Prayer.',
                'Write historical_connection in 110–150 words, giving a specific, well-supported relationship between the event and Christian faith or a biblical theme. Write reflection in 240–300 words across 3–4 focused paragraphs, closely interpreting the passage and applying it to real life without ending with a question. Write gospel_resolution in 100–140 words under an original 3–9 word subtitle; connect the passage to Jesus Christ, His sacrifice on the cross, and grace rather than self-reliance, while respecting the text’s context. Write self_examination and surrender as two distinct, practical, searching open-ended questions of 20–35 words each. Write prayer in 70–100 words, in the first person, beginning naturally with “Lord God” and ending with “Amen.”',
                'Published devotional examples are references for warmth and voice only. Do not copy their wording, titles, interpretations, verses, historical stories, or structure. If an example is shorter, follow the section lengths above instead.',
              ].join(' '),
            },
            { role: 'user', content: JSON.stringify(prompt) },
          ],
          // The requested 600–750 words plus JSON keys/escaping can exceed 1,800 tokens.
          // A larger output budget prevents truncated JSON from making an otherwise good
          // generation unusable.
          max_tokens: 3072,
          temperature: 0.72,
          response_format: { type: 'json_schema', json_schema: schema },
        }),
        signal: AbortSignal.timeout(60_000),
      },
    );
  } catch {
    throw new Error('Cloudflare devotional generation is temporarily unavailable.');
  }

  if (!response.ok) throw new Error('Cloudflare could not generate a devotional right now.');
  let payload: { success?: boolean; result?: { response?: unknown } };
  try {
    payload = await response.json() as typeof payload;
  } catch {
    throw new Error('Cloudflare returned an unreadable devotional response.');
  }
  if (payload.success === false) throw new Error('Cloudflare could not generate a devotional right now.');

  const generated = payload.result?.response;
  const content = parseGeneratedContent(generated);
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new Error('Cloudflare returned a non-object devotional response.');
  }
  const fields = content as Record<string, unknown>;
  const title = requiredText(fields.title, 'title', 100);
  const prayer = finalizePrayer(fields.prayer);

  return {
    title,
    parallel_title: requiredText(fields.parallel_title, 'real-life parallel title', 120),
    verse: {
      reference: verseReference,
      text: verse.text,
      translation: chapter.translation,
      source_url: chapter.source_url,
      copyright_notice: chapter.copyright_notice,
    },
    history,
    historical_connection: requiredText(fields.historical_connection, 'historical connection', 1400),
    reflection: requiredText(fields.reflection, 'reflection', 3200),
    gospel_resolution_title: requiredText(fields.gospel_resolution_title, 'Gospel resolution title', 120),
    gospel_resolution: requiredText(fields.gospel_resolution, 'Gospel resolution', 1600),
    self_examination: requiredText(fields.self_examination, 'self-examination question', 350),
    surrender: requiredText(fields.surrender, 'surrender question', 350),
    prayer,
  };
}
