import { BEASTDOKU_BIOMES, type BeastdokuBiomeId } from './beastdoku-biomes';
import { BEAST_PEGGLE_BIOMES } from './beast-peggle-biomes';

export type BeastPeggleLandscape =
  | "forest" | "ocean" | "mountain" | "crystal" | "dunes" | "aurora"
  | "ice" | "desert" | "volcano" | "island" | "jungle" | "night-desert"
  | "pirate-harbor" | "deep-ocean" | "beach" | "rocky-range" | "japan"
  | "siberia" | "snowy-forest" | "storm-field" | "rainforest" | "canyon"
  | "savannah" | "coral-reef" | "swamp" | "sky-isles";

export type BeastPeggleBackground = {
  index: number;
  biomeId: BeastdokuBiomeId;
  id: string;
  name: string;
  landscape: BeastPeggleLandscape;
  skyTop: string;
  skyMiddle: string;
  skyBottom: string;
  glow: string;
  far: string;
  middle: string;
  foreground: string;
  sparkle: string;
  celestial: string;
};

export type BeastPeggleBackgroundMark =
  | { type: "path"; d: string; fill: string; opacity: number; stroke?: string; strokeWidth?: number }
  | { type: "circle"; cx: number; cy: number; r: number; fill: string; opacity: number }
  | { type: "ellipse"; cx: number; cy: number; rx: number; ry: number; fill: string; opacity: number };

const BACKGROUNDS: Omit<BeastPeggleBackground, "index" | "biomeId">[] = [
  { id: "mosslight-grove", name: "Mosslight Grove", landscape: "forest", skyTop: "#123744", skyMiddle: "#1D6370", skyBottom: "#17484F", glow: "#48A98B", far: "#246457", middle: "#16443F", foreground: "#103833", sparkle: "#D1F1A3", celestial: "#FFCF72" },
  { id: "moonlit-tide", name: "Moonlit Tide", landscape: "ocean", skyTop: "#132A4A", skyMiddle: "#21537A", skyBottom: "#163C62", glow: "#5884B8", far: "#2B6680", middle: "#164658", foreground: "#103849", sparkle: "#C7E6FF", celestial: "#F4D88C" },
  { id: "ember-crater", name: "Ember Crater", landscape: "mountain", skyTop: "#38283C", skyMiddle: "#754248", skyBottom: "#3F3049", glow: "#C4694E", far: "#743F49", middle: "#492B40", foreground: "#34283A", sparkle: "#FFD58F", celestial: "#FFBA55" },
  { id: "prism-caverns", name: "Prism Caverns", landscape: "crystal", skyTop: "#252749", skyMiddle: "#4B4380", skyBottom: "#25375C", glow: "#7D71AF", far: "#4B5685", middle: "#273E60", foreground: "#202D4B", sparkle: "#E9C8FF", celestial: "#F6B98D" },
  { id: "amber-dunes", name: "Amber Dunes", landscape: "dunes", skyTop: "#3B3343", skyMiddle: "#805B59", skyBottom: "#4D4050", glow: "#B9785A", far: "#845A4D", middle: "#513B42", foreground: "#392E3A", sparkle: "#F4D19A", celestial: "#FFE08C" },
  { id: "aurora-canopy", name: "Aurora Canopy", landscape: "aurora", skyTop: "#102F4D", skyMiddle: "#255C77", skyBottom: "#164A5D", glow: "#4AA98B", far: "#267567", middle: "#185248", foreground: "#103C3B", sparkle: "#A6F2D1", celestial: "#F7D98E" },
  { id: "starfall-plateau", name: "Starfall Plateau", landscape: "mountain", skyTop: "#1B2348", skyMiddle: "#354B78", skyBottom: "#263B5D", glow: "#6574A8", far: "#4C5C77", middle: "#283A54", foreground: "#1D2F45", sparkle: "#C7DBFF", celestial: "#F5D29B" },
  { id: "coral-cathedral", name: "Coral Cathedral", landscape: "ocean", skyTop: "#17364E", skyMiddle: "#26717C", skyBottom: "#194C59", glow: "#4D9F9A", far: "#327A78", middle: "#20565A", foreground: "#153C47", sparkle: "#B7EEE0", celestial: "#F4C983" },
  { id: "frostglass-fjord", name: "Frostglass Fjord", landscape: "mountain", skyTop: "#173349", skyMiddle: "#45748A", skyBottom: "#284D67", glow: "#78AFC0", far: "#477F91", middle: "#2C596B", foreground: "#1D4055", sparkle: "#D4F3FF", celestial: "#DFE9FF" },
  { id: "twilight-orchard", name: "Twilight Orchard", landscape: "forest", skyTop: "#2C2850", skyMiddle: "#625071", skyBottom: "#34405E", glow: "#9973A0", far: "#5A5B6C", middle: "#39495B", foreground: "#293A4A", sparkle: "#F2C7E5", celestial: "#FFD995" },
  { id: "jade-waterfall", name: "Jade Waterfall", landscape: "ocean", skyTop: "#143A42", skyMiddle: "#2B7772", skyBottom: "#194E54", glow: "#55AE91", far: "#2F8275", middle: "#205E59", foreground: "#164444", sparkle: "#C4F4C2", celestial: "#F7D782" },
  { id: "cinder-valley", name: "Cinder Valley", landscape: "dunes", skyTop: "#332C42", skyMiddle: "#744755", skyBottom: "#42334A", glow: "#BD6459", far: "#79454B", middle: "#4D3542", foreground: "#382C3B", sparkle: "#FFD0A1", celestial: "#FFC16D" },
  { id: "violet-spires", name: "Violet Spires", landscape: "crystal", skyTop: "#28264D", skyMiddle: "#554176", skyBottom: "#302E57", glow: "#986EBA", far: "#62517D", middle: "#393958", foreground: "#272C49", sparkle: "#E3C3FF", celestial: "#F7D3A2" },
  { id: "sunken-temple", name: "Sunken Temple", landscape: "ocean", skyTop: "#172F48", skyMiddle: "#286274", skyBottom: "#1A475A", glow: "#408F9A", far: "#2F7078", middle: "#20515D", foreground: "#163C4B", sparkle: "#9FE7E6", celestial: "#EFC979" },
  { id: "moonstone-meadow", name: "Moonstone Meadow", landscape: "forest", skyTop: "#1D344C", skyMiddle: "#496B79", skyBottom: "#2C5361", glow: "#65958E", far: "#4B776B", middle: "#315A51", foreground: "#20443F", sparkle: "#D0EEBA", celestial: "#E8E7C1" },
  { id: "comet-desert", name: "Comet Desert", landscape: "dunes", skyTop: "#302947", skyMiddle: "#694D70", skyBottom: "#3A3D5C", glow: "#A16E82", far: "#805969", middle: "#4F4054", foreground: "#36354A", sparkle: "#D6C8FF", celestial: "#FFCF7A" },
  { id: "stormpeak", name: "Stormpeak", landscape: "mountain", skyTop: "#202F4A", skyMiddle: "#3D5871", skyBottom: "#253D58", glow: "#557B91", far: "#475B6C", middle: "#2D4357", foreground: "#1E3449", sparkle: "#B8DAEB", celestial: "#D7D9E6" },
  { id: "sapphire-grotto", name: "Sapphire Grotto", landscape: "crystal", skyTop: "#172A53", skyMiddle: "#2E4D84", skyBottom: "#1F3E69", glow: "#4777B2", far: "#365F91", middle: "#24496F", foreground: "#183652", sparkle: "#B7DFFF", celestial: "#F0D69B" },
  { id: "lantern-marsh", name: "Lantern Marsh", landscape: "forest", skyTop: "#18363B", skyMiddle: "#3C6D5B", skyBottom: "#244D49", glow: "#6C9F68", far: "#49745D", middle: "#305744", foreground: "#203D3A", sparkle: "#E1DB91", celestial: "#F3C875" },
  { id: "rose-quartz-canyon", name: "Rose Quartz Canyon", landscape: "mountain", skyTop: "#3B2B4B", skyMiddle: "#79536D", skyBottom: "#4A3D5B", glow: "#B17391", far: "#795A72", middle: "#513E59", foreground: "#39344D", sparkle: "#F1C8DF", celestial: "#FFD89A" },
  { id: "deepcurrent-reef", name: "Deepcurrent Reef", landscape: "ocean", skyTop: "#102D43", skyMiddle: "#1F5C6D", skyBottom: "#123D50", glow: "#328B8E", far: "#2B6F78", middle: "#1D4D5D", foreground: "#123647", sparkle: "#8EE4D6", celestial: "#F4D47D" },
  { id: "solar-flare-ridge", name: "Solar Flare Ridge", landscape: "dunes", skyTop: "#382A43", skyMiddle: "#805154", skyBottom: "#4D394A", glow: "#D17A55", far: "#8A5549", middle: "#573B43", foreground: "#3A2F40", sparkle: "#FFD297", celestial: "#FFD763" },
  { id: "midnight-bloom", name: "Midnight Bloom", landscape: "forest", skyTop: "#212846", skyMiddle: "#464B72", skyBottom: "#293A57", glow: "#71759C", far: "#53626C", middle: "#354C58", foreground: "#243A48", sparkle: "#D8D2FF", celestial: "#E8C9F4" },
  { id: "glasswing-cavern", name: "Glasswing Cavern", landscape: "crystal", skyTop: "#183A4B", skyMiddle: "#3A687B", skyBottom: "#204D64", glow: "#68A1AE", far: "#3F7181", middle: "#2A5267", foreground: "#1B3E53", sparkle: "#C7F1EA", celestial: "#F3D9A0" },
  { id: "cloudbreak-isles", name: "Cloudbreak Isles", landscape: "ocean", skyTop: "#1B3455", skyMiddle: "#416D8C", skyBottom: "#284C70", glow: "#6A9BB5", far: "#4A7786", middle: "#305C6A", foreground: "#203F56", sparkle: "#C5E9FF", celestial: "#FFE09C" },
  { id: "firefly-basin", name: "Firefly Basin", landscape: "forest", skyTop: "#17383C", skyMiddle: "#34665A", skyBottom: "#1E4B45", glow: "#57996E", far: "#3F775A", middle: "#2A5B49", foreground: "#1D423A", sparkle: "#D8E887", celestial: "#F4D47D" },
  { id: "amethyst-badlands", name: "Amethyst Badlands", landscape: "dunes", skyTop: "#302A51", skyMiddle: "#5C4E7D", skyBottom: "#353B62", glow: "#8171B3", far: "#685A82", middle: "#454566", foreground: "#303650", sparkle: "#D6C2FF", celestial: "#F4D48D" },
  { id: "glacial-aurora", name: "Glacial Aurora", landscape: "aurora", skyTop: "#112D47", skyMiddle: "#2E6079", skyBottom: "#1A465F", glow: "#54A5A8", far: "#367688", middle: "#24576A", foreground: "#173F56", sparkle: "#B8F1EE", celestial: "#DDEBFF" },
  { id: "meteor-garden", name: "Meteor Garden", landscape: "crystal", skyTop: "#2D2948", skyMiddle: "#5E4F78", skyBottom: "#343B5E", glow: "#8D779B", far: "#625F7F", middle: "#424B67", foreground: "#2E3B54", sparkle: "#E8D4FF", celestial: "#F8D99A" },
  { id: "sunburst-savannah", name: "Sunburst Savannah", landscape: "dunes", skyTop: "#3C3044", skyMiddle: "#825756", skyBottom: "#4D414D", glow: "#C7865A", far: "#89624D", middle: "#5A483F", foreground: "#3D3838", sparkle: "#FFE0A0", celestial: "#FFD977" },
  { id: "ice-crown-glacier", name: "Ice Crown Glacier", landscape: "ice", skyTop: "#102B4A", skyMiddle: "#4A829A", skyBottom: "#214C6B", glow: "#79D3E1", far: "#719EB1", middle: "#3A6E89", foreground: "#244B67", sparkle: "#D9FAFF", celestial: "#E8F5FF" },
  { id: "sunscorch-desert", name: "Sunscorch Desert", landscape: "desert", skyTop: "#493449", skyMiddle: "#A5654E", skyBottom: "#5B4147", glow: "#E39B59", far: "#A66C4D", middle: "#6F4B43", foreground: "#49373B", sparkle: "#FFE0A1", celestial: "#FFD477" },
  { id: "inferno-caldera", name: "Inferno Caldera", landscape: "volcano", skyTop: "#241C35", skyMiddle: "#71384A", skyBottom: "#38283B", glow: "#ED7044", far: "#70404A", middle: "#4C303D", foreground: "#332632", sparkle: "#FFC266", celestial: "#FF9B52" },
  { id: "driftwood-island", name: "Driftwood Island", landscape: "island", skyTop: "#183850", skyMiddle: "#478292", skyBottom: "#21556B", glow: "#6AC7B4", far: "#398276", middle: "#285A55", foreground: "#1C4145", sparkle: "#D4F3C2", celestial: "#FFE19A" },
  { id: "emerald-rainforest", name: "Emerald Rainforest", landscape: "jungle", skyTop: "#102B32", skyMiddle: "#276451", skyBottom: "#173F3C", glow: "#58A966", far: "#34724E", middle: "#24553D", foreground: "#173D34", sparkle: "#C9E889", celestial: "#E8D985" },
  { id: "dune-moonrise", name: "Dune Moonrise", landscape: "night-desert", skyTop: "#171D3C", skyMiddle: "#41436B", skyBottom: "#282D4B", glow: "#7679B0", far: "#6C5A72", middle: "#4C405B", foreground: "#32344F", sparkle: "#D8D9FF", celestial: "#EAE9FF" },
  { id: "blackflag-harbor", name: "Blackflag Harbor", landscape: "pirate-harbor", skyTop: "#101F39", skyMiddle: "#33536C", skyBottom: "#1B3D53", glow: "#648B9C", far: "#385D67", middle: "#29454E", foreground: "#1B333F", sparkle: "#D9D09D", celestial: "#EBD49A" },
  { id: "abyssal-current", name: "Abyssal Current", landscape: "deep-ocean", skyTop: "#071B39", skyMiddle: "#145379", skyBottom: "#0B3151", glow: "#2B9DB1", far: "#21697A", middle: "#174C63", foreground: "#103448", sparkle: "#8CE8F1", celestial: "#C0F5F3" },
  { id: "golden-shore", name: "Golden Shore", landscape: "beach", skyTop: "#24455A", skyMiddle: "#6E9AA0", skyBottom: "#3E6D79", glow: "#E5B56E", far: "#73947C", middle: "#466E63", foreground: "#2D514D", sparkle: "#F6E6A6", celestial: "#FFE096" },
  { id: "thunderstone-range", name: "Thunderstone Range", landscape: "rocky-range", skyTop: "#202A42", skyMiddle: "#52657A", skyBottom: "#2B4257", glow: "#7892A3", far: "#52677A", middle: "#394F61", foreground: "#263D51", sparkle: "#D0E3E8", celestial: "#DDE3E7" },
  { id: "sakura-lantern-shrine", name: "Sakura Lantern Shrine", landscape: "japan", skyTop: "#332844", skyMiddle: "#875D78", skyBottom: "#493E61", glow: "#D28BA5", far: "#76576E", middle: "#57465D", foreground: "#3B394D", sparkle: "#FFD1E2", celestial: "#FFDCA5" },
  { id: "siberian-aurora", name: "Siberian Aurora", landscape: "siberia", skyTop: "#102941", skyMiddle: "#3F647C", skyBottom: "#203E5A", glow: "#6DBCA8", far: "#547889", middle: "#35576E", foreground: "#213F58", sparkle: "#D8F4FF", celestial: "#E5E8F8" },
  { id: "snowpine-forest", name: "Snowpine Forest", landscape: "snowy-forest", skyTop: "#19314A", skyMiddle: "#668397", skyBottom: "#304E68", glow: "#A4CBD3", far: "#64859A", middle: "#3D6279", foreground: "#29485F", sparkle: "#F1FBFF", celestial: "#EAF4FF" },
  { id: "tempest-prairie", name: "Tempest Prairie", landscape: "storm-field", skyTop: "#202A3D", skyMiddle: "#536074", skyBottom: "#2E4859", glow: "#7893A0", far: "#526B70", middle: "#385552", foreground: "#263F43", sparkle: "#D2E4E1", celestial: "#C9D7DC" },
  { id: "orchid-monsoon", name: "Orchid Monsoon", landscape: "rainforest", skyTop: "#1C3447", skyMiddle: "#527C78", skyBottom: "#284E55", glow: "#95B98C", far: "#4D7968", middle: "#335D53", foreground: "#203F42", sparkle: "#F1D0BB", celestial: "#F4D69B" },
  { id: "mirage-canyon", name: "Mirage Canyon", landscape: "canyon", skyTop: "#3B3047", skyMiddle: "#A06C59", skyBottom: "#5A4754", glow: "#D69260", far: "#A36A52", middle: "#704A46", foreground: "#483641", sparkle: "#FFE0AC", celestial: "#FFD48D" },
  { id: "baobab-savannah", name: "Baobab Savannah", landscape: "savannah", skyTop: "#383047", skyMiddle: "#92624F", skyBottom: "#57484A", glow: "#D59A5D", far: "#97704D", middle: "#68513F", foreground: "#453A37", sparkle: "#F7D99A", celestial: "#FFD67F" },
  { id: "moonlit-coral-reef", name: "Moonlit Coral Reef", landscape: "coral-reef", skyTop: "#112A49", skyMiddle: "#326B80", skyBottom: "#1A465D", glow: "#55B8BE", far: "#327C80", middle: "#255B68", foreground: "#193F55", sparkle: "#B7F1E8", celestial: "#E5DCB1" },
  { id: "mistfen-swamp", name: "Mistfen Swamp", landscape: "swamp", skyTop: "#142C32", skyMiddle: "#496657", skyBottom: "#243F3E", glow: "#94A66E", far: "#536A52", middle: "#394F44", foreground: "#263C39", sparkle: "#DDE29B", celestial: "#EBD89B" },
  { id: "skyglass-floating-isles", name: "Skyglass Floating Isles", landscape: "sky-isles", skyTop: "#173451", skyMiddle: "#5886A7", skyBottom: "#2C5271", glow: "#86C9CF", far: "#4D8290", middle: "#356372", foreground: "#244858", sparkle: "#D3F5FF", celestial: "#FFE6A3" },
];

export const BEAST_PEGGLE_BACKGROUND_COUNT = BACKGROUNDS.length;

export function getBeastPeggleBackground(levelKey: string | number | null | undefined): BeastPeggleBackground {
  const key = String(levelKey ?? "beast-peggle-default");
  let hash = 2_166_136_261;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 16_777_619);
  }
  const index = (hash >>> 0) % BACKGROUNDS.length;
  const scene = BACKGROUNDS[index]!;
  const biomeId = BEAST_PEGGLE_BIOMES[scene.id];
  const biome = BEASTDOKU_BIOMES.find(item => item.id === biomeId);
  if (!biome) throw new Error(`Missing shared habitat for Peggle scene: ${scene.id}`);
  return { ...scene, index, biomeId, name: biome.name };
}

export function getBeastPeggleBackgroundMarks(scene: BeastPeggleBackground): BeastPeggleBackgroundMark[] {
  const marks: BeastPeggleBackgroundMark[] = [];
  const { index } = scene;
  const celestialX = 100 + ((index * 173 + 91) % 800);
  const celestialY = 150 + ((index * 67 + 23) % 310);
  const celestialRadius = 45 + (index % 4) * 8;
  marks.push(
    { type: "circle", cx: celestialX, cy: celestialY, r: celestialRadius * 1.8, fill: scene.glow, opacity: 0.14 },
    { type: "circle", cx: celestialX, cy: celestialY, r: celestialRadius, fill: scene.celestial, opacity: 0.72 },
  );
  if (index % 3 === 1) {
    marks.push({ type: "circle", cx: celestialX + celestialRadius * 0.42, cy: celestialY - celestialRadius * 0.18, r: celestialRadius * 0.86, fill: scene.skyMiddle, opacity: 0.92 });
  } else if (index % 3 === 2) {
    marks.push({ type: "ellipse", cx: celestialX, cy: celestialY, rx: celestialRadius * 1.7, ry: celestialRadius * 0.34, fill: scene.sparkle, opacity: 0.36 });
  }

  for (let star = 0; star < 11; star += 1) {
    marks.push({
      type: "circle",
      cx: 32 + ((star * 157 + index * 73) % 936),
      cy: 215 + ((star * 83 + index * 41) % 720),
      r: 2 + ((star + index) % 3),
      fill: scene.sparkle,
      opacity: 0.18 + ((star * 7 + index) % 5) * 0.035,
    });
  }

  switch (scene.landscape) {
    case "forest":
      marks.push(
        { type: "path", d: "M0 1190 Q145 1060 290 1180 T575 1160 T1000 1188 V1500 H0Z", fill: scene.far, opacity: 0.52 },
        { type: "path", d: "M0 1320 Q170 1192 350 1328 T690 1290 T1000 1320 V1500 H0Z", fill: scene.middle, opacity: 0.72 },
        { type: "path", d: "M0 1400 Q220 1300 420 1410 T790 1370 T1000 1410 V1500 H0Z", fill: scene.foreground, opacity: 0.86 },
        { type: "path", d: "M45 1220 L112 1030 L180 1220Z M142 1260 L220 1015 L298 1260Z M750 1210 L823 1000 L896 1210Z M855 1255 L928 1035 L1000 1255Z", fill: scene.foreground, opacity: 0.48 },
      );
      break;
    case "ocean":
      marks.push(
        { type: "path", d: "M0 1120 Q140 1070 280 1120 T560 1120 T840 1120 T1120 1120 V1500 H0Z", fill: scene.far, opacity: 0.5 },
        { type: "path", d: "M0 1220 Q140 1165 280 1220 T560 1220 T840 1220 T1120 1220 V1500 H0Z", fill: scene.middle, opacity: 0.68 },
        { type: "path", d: "M0 1360 Q160 1295 320 1360 T640 1360 T960 1360 T1280 1360 V1500 H0Z", fill: scene.foreground, opacity: 0.82 },
        { type: "path", d: "M70 1180 Q150 1152 230 1180 M375 1270 Q455 1242 535 1270 M690 1172 Q770 1144 850 1172", fill: "none", stroke: scene.sparkle, strokeWidth: 8, opacity: 0.35 },
      );
      break;
    case "mountain":
      marks.push(
        { type: "path", d: "M0 1190 L110 970 L210 1105 L350 810 L500 1120 L655 885 L790 1090 L900 900 L1000 1175 V1500 H0Z", fill: scene.far, opacity: 0.52 },
        { type: "path", d: "M0 1305 L150 1130 L275 1260 L450 1020 L600 1285 L760 1090 L900 1255 L1000 1160 V1500 H0Z", fill: scene.middle, opacity: 0.7 },
        { type: "path", d: "M0 1400 Q205 1300 410 1405 T820 1395 T1000 1410 V1500 H0Z", fill: scene.foreground, opacity: 0.86 },
      );
      break;
    case "crystal":
      marks.push(
        { type: "path", d: "M0 1325 L80 1160 L145 1280 L220 1085 L290 1300 L350 1225 V1500 H0Z M1000 1325 L920 1160 L855 1280 L780 1085 L710 1300 L650 1225 V1500 H1000Z", fill: scene.far, opacity: 0.54 },
        { type: "path", d: "M0 1405 L110 1250 L190 1385 L270 1190 L340 1400 V1500 H0Z M1000 1405 L890 1250 L810 1385 L730 1190 L660 1400 V1500 H1000Z", fill: scene.middle, opacity: 0.76 },
        { type: "path", d: "M78 1290 L145 1138 L174 1290Z M824 1290 L891 1138 L920 1290Z", fill: scene.sparkle, opacity: 0.2, stroke: scene.sparkle, strokeWidth: 4 },
      );
      break;
    case "dunes":
      marks.push(
        { type: "path", d: "M0 1170 Q170 1010 360 1165 T740 1145 T1120 1170 V1500 H0Z", fill: scene.far, opacity: 0.5 },
        { type: "path", d: "M0 1290 Q190 1130 400 1295 T820 1265 T1200 1290 V1500 H0Z", fill: scene.middle, opacity: 0.7 },
        { type: "path", d: "M0 1405 Q200 1260 420 1400 T850 1380 T1200 1410 V1500 H0Z", fill: scene.foreground, opacity: 0.86 },
        { type: "path", d: "M80 1220 Q225 1100 370 1215 M510 1340 Q660 1215 810 1335", fill: "none", stroke: scene.sparkle, strokeWidth: 7, opacity: 0.27 },
      );
      break;
    case "aurora":
      marks.push(
        { type: "path", d: "M-40 705 Q190 575 405 725 T820 690 T1100 730", fill: "none", stroke: scene.glow, strokeWidth: 56, opacity: 0.1 },
        { type: "path", d: "M-30 820 Q200 685 420 830 T820 795 T1100 835", fill: "none", stroke: scene.sparkle, strokeWidth: 24, opacity: 0.12 },
        { type: "path", d: "M0 1240 Q180 1110 360 1240 T720 1220 T1080 1245 V1500 H0Z", fill: scene.far, opacity: 0.58 },
        { type: "path", d: "M0 1370 Q220 1250 440 1370 T880 1350 T1200 1375 V1500 H0Z", fill: scene.foreground, opacity: 0.84 },
      );
      break;
    case "ice":
      marks.push(
        { type: "path", d: "M0 1245 L125 1010 L205 1125 L345 850 L470 1120 L605 895 L735 1135 L865 920 L1000 1210 V1500 H0Z", fill: scene.far, opacity: 0.56 },
        { type: "path", d: "M345 850 L312 927 L350 908 L386 954 L407 932 L470 1120 M605 895 L567 971 L609 951 L642 995 L668 969 L735 1135", fill: scene.sparkle, opacity: 0.42 },
        { type: "path", d: "M0 1360 Q150 1260 300 1360 T600 1360 T900 1360 T1200 1360 V1500 H0Z", fill: scene.middle, opacity: 0.72 },
        { type: "path", d: "M120 1310l18 28-18 28-18-28z M830 1190l15 24-15 24-15-24z M720 1360l12 20-12 20-12-20z", fill: scene.sparkle, opacity: 0.45 },
      );
      break;
    case "desert":
      marks.push(
        { type: "path", d: "M0 1170 Q150 1040 315 1175 T650 1150 T1000 1165 V1500 H0Z", fill: scene.far, opacity: 0.52 },
        { type: "path", d: "M0 1300 Q175 1160 365 1305 T735 1275 T1100 1300 V1500 H0Z", fill: scene.middle, opacity: 0.72 },
        { type: "path", d: "M0 1410 Q205 1300 420 1410 T850 1385 T1200 1410 V1500 H0Z", fill: scene.foreground, opacity: 0.87 },
        { type: "path", d: "M175 1210V1105q0-38 24-38t24 38v105m-48-48h-27q-25 0-25-31v-22m100 44h25q25 0 25-30v-20 M760 1265V1175q0-28 18-28t18 28v90m-36-38h-24q-20 0-20-26v-16", fill: "none", stroke: scene.sparkle, strokeWidth: 12, opacity: 0.4 },
      );
      break;
    case "volcano":
      marks.push(
        { type: "path", d: "M0 1370 L160 1240 L265 1285 L440 840 L500 875 L565 840 L740 1295 L850 1245 L1000 1375 V1500 H0Z", fill: scene.far, opacity: 0.78 },
        { type: "path", d: "M410 920 Q500 955 590 920 L570 1015 Q500 1065 430 1015Z", fill: scene.celestial, opacity: 0.62 },
        { type: "path", d: "M482 1040 Q425 1160 474 1250 T450 1400 M523 1040 Q582 1165 530 1250 T565 1400 M500 1040V1275", fill: "none", stroke: scene.glow, strokeWidth: 15, opacity: 0.62 },
        { type: "path", d: "M0 1430 Q210 1350 420 1430 T840 1415 T1200 1440 V1500 H0Z", fill: scene.foreground, opacity: 0.9 },
      );
      break;
    case "island":
      marks.push(
        { type: "path", d: "M0 1165 Q150 1115 300 1165 T600 1165 T900 1165 T1200 1165 V1500 H0Z", fill: scene.far, opacity: 0.55 },
        { type: "path", d: "M0 1295 Q160 1235 320 1295 T640 1295 T960 1295 T1280 1295 V1500 H0Z", fill: scene.middle, opacity: 0.7 },
        { type: "path", d: "M265 1325 Q370 1200 500 1222 Q650 1205 755 1325 Q675 1380 510 1370 Q350 1380 265 1325Z", fill: scene.foreground, opacity: 0.92 },
        { type: "path", d: "M368 1255Q350 1130 292 1040 M368 1255Q430 1130 494 1080 M368 1255Q282 1170 225 1160 M630 1250Q680 1135 770 1095 M630 1250Q560 1145 525 1110", fill: "none", stroke: scene.sparkle, strokeWidth: 12, opacity: 0.56 },
        { type: "ellipse", cx: 500, cy: 1365, rx: 250, ry: 24, fill: scene.glow, opacity: 0.32 },
      );
      break;
    case "jungle":
      marks.push(
        { type: "path", d: "M0 1160 Q90 1015 185 1150 T375 1130 T565 1145 T760 1115 T1000 1155 V1500 H0Z", fill: scene.far, opacity: 0.55 },
        { type: "path", d: "M0 1320 Q170 1175 345 1320 T700 1295 T1050 1320 V1500 H0Z", fill: scene.middle, opacity: 0.72 },
        { type: "path", d: "M80 1320 Q70 1080 125 1010 Q180 1080 172 1320 M820 1310 Q805 1060 865 980 Q925 1060 910 1310 M490 1360Q475 1160 510 1080Q550 1170 540 1360", fill: "none", stroke: scene.foreground, strokeWidth: 32, opacity: 0.82 },
        { type: "path", d: "M100 1125 Q15 1060 32 1005 Q110 1020 125 1080 Q140 1005 225 970 Q230 1045 150 1110 M845 1095 Q755 1030 785 965 Q860 1000 875 1050 Q905 975 978 970 Q972 1045 900 1102 M470 1170 Q400 1100 420 1040 Q480 1060 505 1110 Q530 1045 590 1020 Q590 1090 525 1155", fill: scene.sparkle, opacity: 0.38 },
      );
      break;
    case "night-desert":
      marks.push(
        { type: "path", d: "M0 1180 Q170 1035 340 1180 T680 1170 T1000 1178 V1500 H0Z", fill: scene.far, opacity: 0.58 },
        { type: "path", d: "M0 1335 Q175 1205 365 1335 T745 1310 T1120 1335 V1500 H0Z", fill: scene.middle, opacity: 0.76 },
        { type: "path", d: "M0 1430 Q230 1325 460 1430 T920 1410 T1200 1430 V1500 H0Z", fill: scene.foreground, opacity: 0.9 },
        { type: "path", d: "M200 1260V1160q0-30 20-30t20 30v100m-40-42h-22q-20 0-20-24v-20m82 44h22q20 0 20-24v-20 M790 1330V1240q0-27 18-27t18 27v90", fill: "none", stroke: scene.sparkle, strokeWidth: 10, opacity: 0.32 },
        { type: "circle", cx: 760, cy: 330, r: 82, fill: scene.sparkle, opacity: 0.18 },
      );
      break;
    case "pirate-harbor":
      marks.push(
        { type: "path", d: "M0 1190 Q140 1130 280 1190 T560 1190 T840 1190 T1120 1190 V1500 H0Z", fill: scene.far, opacity: 0.52 },
        { type: "path", d: "M0 1320 Q160 1250 320 1320 T640 1320 T960 1320 T1280 1320 V1500 H0Z", fill: scene.middle, opacity: 0.68 },
        { type: "path", d: "M255 1285 L745 1285 L682 1385 Q500 1420 320 1385Z", fill: scene.foreground, opacity: 0.9 },
        { type: "path", d: "M490 1288V935 M490 955L315 1215H490Z M512 980L690 1215H512Z M710 1285V1085 M710 1105L610 1260H710Z M710 1105L815 1260H710Z M420 1295l-35 40m155-40 35 40", fill: scene.sparkle, opacity: 0.5 },
        { type: "path", d: "M490 935l78 28-78 28z M710 1085l52 20-52 20z", fill: scene.celestial, opacity: 0.66 },
      );
      break;
    case "deep-ocean":
      marks.push(
        { type: "path", d: "M0 1000 Q120 945 240 1000 T480 1000 T720 1000 T960 1000 T1200 1000 V1500 H0Z", fill: scene.far, opacity: 0.42 },
        { type: "path", d: "M0 1190 Q145 1120 290 1190 T580 1190 T870 1190 T1160 1190 V1500 H0Z", fill: scene.middle, opacity: 0.62 },
        { type: "path", d: "M0 1380 Q180 1290 360 1380 T720 1380 T1080 1380 V1500 H0Z", fill: scene.foreground, opacity: 0.82 },
        { type: "path", d: "M205 1230 Q260 1170 315 1230 Q260 1290 205 1230 M680 1080 Q735 1025 790 1080 Q735 1135 680 1080 M760 1320 Q800 1275 840 1320 Q800 1365 760 1320", fill: scene.sparkle, opacity: 0.45 },
        { type: "circle", cx: 235, cy: 1225, r: 7, fill: scene.celestial, opacity: 0.8 },
        { type: "circle", cx: 710, cy: 1075, r: 6, fill: scene.celestial, opacity: 0.75 },
      );
      break;
    case "beach":
      marks.push(
        { type: "path", d: "M0 1150 Q180 1090 360 1150 T720 1150 T1080 1150 V1500 H0Z", fill: scene.far, opacity: 0.48 },
        { type: "path", d: "M0 1270 Q180 1190 360 1270 T720 1270 T1080 1270 V1500 H0Z", fill: scene.middle, opacity: 0.66 },
        { type: "path", d: "M0 1375 Q180 1305 360 1375 T720 1375 T1080 1375 V1500 H0Z", fill: scene.foreground, opacity: 0.8 },
        { type: "path", d: "M100 1410 Q300 1350 480 1412 T900 1400", fill: "none", stroke: scene.sparkle, strokeWidth: 14, opacity: 0.5 },
        { type: "path", d: "M845 1275Q815 1125 745 1040 M845 1275Q887 1125 940 1090 M845 1275Q770 1180 702 1170", fill: "none", stroke: scene.foreground, strokeWidth: 18, opacity: 0.72 },
        { type: "path", d: "M736 1055Q695 1000 675 1018 M750 1048Q780 980 840 972 M755 1065Q820 1030 875 1042", fill: "none", stroke: scene.sparkle, strokeWidth: 10, opacity: 0.55 },
      );
      break;
    case "rocky-range":
      marks.push(
        { type: "path", d: "M0 1305 L120 1050 L210 1180 L355 805 L500 1160 L642 900 L790 1200 L895 980 L1000 1255 V1500 H0Z", fill: scene.far, opacity: 0.62 },
        { type: "path", d: "M355 805 L325 900 L360 885 L395 932 L425 910 L500 1160 M642 900 L605 977 L645 959 L682 1005 L708 982 L790 1200", fill: scene.sparkle, opacity: 0.42 },
        { type: "path", d: "M0 1380 L170 1190 L295 1310 L455 1080 L620 1350 L800 1160 L1000 1375 V1500 H0Z", fill: scene.middle, opacity: 0.77 },
        { type: "path", d: "M0 1450 Q250 1360 500 1450 T1000 1450 V1500 H0Z", fill: scene.foreground, opacity: 0.9 },
      );
      break;
    case "japan":
      marks.push(
        { type: "path", d: "M0 1310 Q180 1215 360 1310 T720 1300 T1080 1310 V1500 H0Z", fill: scene.far, opacity: 0.55 },
        { type: "path", d: "M265 1260 L500 930 L735 1260Z", fill: scene.middle, opacity: 0.68 },
        { type: "path", d: "M435 1020 L500 930 L565 1020 L530 1008 L500 985 L470 1008Z", fill: scene.sparkle, opacity: 0.7 },
        { type: "path", d: "M0 1395 Q180 1300 360 1395 T720 1380 T1080 1395 V1500 H0Z", fill: scene.foreground, opacity: 0.82 },
        { type: "path", d: "M180 1285V1195 M310 1285V1195 M150 1195H340 M162 1195Q245 1110 328 1195 M170 1155H321 M205 1195V1285 M285 1195V1285 M660 1320V1225 M805 1320V1225 M625 1225H840 M642 1225Q730 1135 823 1225 M646 1180H820 M680 1225V1320 M785 1225V1320", fill: "none", stroke: scene.celestial, strokeWidth: 13, opacity: 0.68 },
        { type: "circle", cx: 104, cy: 1190, r: 14, fill: scene.sparkle, opacity: 0.7 },
        { type: "circle", cx: 885, cy: 1120, r: 18, fill: scene.sparkle, opacity: 0.64 },
        { type: "circle", cx: 930, cy: 1200, r: 11, fill: scene.sparkle, opacity: 0.78 },
      );
      break;
    case "siberia":
      marks.push(
        { type: "path", d: "M0 1280 L100 1120 L200 1280 L285 1070 L370 1280 L480 1100 L590 1280 L700 1050 L810 1280 L900 1100 L1000 1280 V1500 H0Z", fill: scene.far, opacity: 0.64 },
        { type: "path", d: "M0 1370 Q180 1300 360 1370 T720 1360 T1080 1370 V1500 H0Z", fill: scene.middle, opacity: 0.78 },
        { type: "path", d: "M345 1280V1185h165v95m-188-95 105-92 132 92M385 1230h36v50h-36m58-50h38v30h-38", fill: "none", stroke: scene.celestial, strokeWidth: 10, opacity: 0.58 },
        { type: "path", d: "M55 1320l45-76 45 76z M235 1320l50-92 50 92z M750 1320l55-95 55 95z M880 1320l42-75 42 75z", fill: scene.sparkle, opacity: 0.34 },
        { type: "path", d: "M0 1440 Q250 1360 500 1440 T1000 1440 V1500 H0Z", fill: scene.foreground, opacity: 0.9 },
      );
      break;
    case "snowy-forest":
      marks.push(
        { type: "path", d: "M0 1230 L90 1050 L180 1230 L255 995 L350 1230 L440 1055 L530 1230 L630 990 L730 1230 L820 1030 L920 1230 L1000 1080 L1060 1240 V1500 H0Z", fill: scene.far, opacity: 0.62 },
        { type: "path", d: "M70 1120l20-70 20 70z M235 1080l20-85 20 85z M610 1080l20-90 20 90z M800 1110l20-80 20 80z", fill: scene.sparkle, opacity: 0.62 },
        { type: "path", d: "M0 1350 Q170 1270 340 1350 T680 1350 T1020 1350 V1500 H0Z", fill: scene.middle, opacity: 0.76 },
        { type: "circle", cx: 140, cy: 900, r: 7, fill: scene.sparkle, opacity: 0.7 },
        { type: "circle", cx: 470, cy: 1100, r: 6, fill: scene.sparkle, opacity: 0.75 },
        { type: "circle", cx: 860, cy: 930, r: 8, fill: scene.sparkle, opacity: 0.68 },
        { type: "path", d: "M0 1430 Q230 1350 460 1430 T920 1420 T1200 1440 V1500 H0Z", fill: scene.foreground, opacity: 0.9 },
      );
      break;
    case "storm-field":
      marks.push(
        { type: "ellipse", cx: 250, cy: 430, rx: 175, ry: 64, fill: scene.middle, opacity: 0.4 },
        { type: "ellipse", cx: 360, cy: 410, rx: 145, ry: 82, fill: scene.middle, opacity: 0.5 },
        { type: "ellipse", cx: 775, cy: 560, rx: 210, ry: 74, fill: scene.far, opacity: 0.4 },
        { type: "path", d: "M360 455 L315 555 L365 545 L335 655 L430 515 L380 530 L405 455Z M800 610 L765 680 L807 672 L780 755 L860 650 L817 662 L838 610Z", fill: scene.celestial, opacity: 0.72 },
        { type: "path", d: "M0 1220 Q160 1120 320 1220 T640 1210 T960 1220 T1280 1210 V1500 H0Z", fill: scene.far, opacity: 0.58 },
        { type: "path", d: "M0 1370 Q180 1250 360 1370 T720 1350 T1080 1370 V1500 H0Z", fill: scene.middle, opacity: 0.76 },
        { type: "path", d: "M0 1470 Q250 1375 500 1470 T1000 1460 V1500 H0Z", fill: scene.foreground, opacity: 0.9 },
      );
      break;
    case "rainforest":
      marks.push(
        { type: "path", d: "M0 1130 Q140 980 270 1140 T530 1100 T800 1120 T1080 1115 V1500 H0Z", fill: scene.far, opacity: 0.55 },
        { type: "path", d: "M0 1320 Q170 1165 340 1320 T680 1300 T1020 1320 V1500 H0Z", fill: scene.middle, opacity: 0.72 },
        { type: "path", d: "M0 1000 Q90 1100 30 1200 M1000 930 Q890 1030 970 1160 M180 1080 Q255 1150 205 1235 M830 1085 Q755 1150 800 1230", fill: "none", stroke: scene.glow, strokeWidth: 18, opacity: 0.42 },
        { type: "path", d: "M470 1170 Q445 1300 490 1400 M515 1180 Q535 1300 505 1400 M500 1250 Q435 1305 455 1370 M505 1285 Q565 1320 550 1380", fill: "none", stroke: scene.sparkle, strokeWidth: 16, opacity: 0.55 },
        { type: "path", d: "M0 1420 Q250 1340 500 1420 T1000 1420 V1500 H0Z", fill: scene.foreground, opacity: 0.9 },
      );
      break;
    case "canyon":
      marks.push(
        { type: "path", d: "M0 890 L170 890 L130 1055 L250 1055 L210 1200 L330 1200 L290 1370 H0Z M1000 850 L820 850 L865 1015 L750 1015 L795 1175 L665 1175 L710 1380 H1000Z", fill: scene.far, opacity: 0.58 },
        { type: "path", d: "M0 1040 L145 1040 L110 1190 L260 1190 L225 1360 H0Z M1000 1000 L850 1000 L890 1160 L740 1160 L780 1360 H1000Z", fill: scene.middle, opacity: 0.78 },
        { type: "path", d: "M330 1370 Q440 1260 500 1350 Q560 1260 670 1370 Q600 1450 500 1400 Q400 1450 330 1370Z", fill: scene.glow, opacity: 0.42 },
        { type: "path", d: "M90 960H165 M55 1105H128 M835 940H915 M875 1100H955", fill: "none", stroke: scene.sparkle, strokeWidth: 8, opacity: 0.35 },
      );
      break;
    case "savannah":
      marks.push(
        { type: "path", d: "M0 1250 Q220 1170 440 1250 T880 1240 T1200 1250 V1500 H0Z", fill: scene.far, opacity: 0.54 },
        { type: "path", d: "M0 1390 Q240 1290 480 1390 T960 1380 T1200 1390 V1500 H0Z", fill: scene.middle, opacity: 0.74 },
        { type: "path", d: "M210 1300V1100 M210 1120 Q120 1080 105 1115 Q150 1160 208 1145 Q240 1090 315 1100 Q300 1140 212 1150 M780 1330V1160 M780 1180 Q710 1140 690 1175 Q730 1210 780 1200 Q820 1145 882 1165 Q850 1200 783 1205", fill: "none", stroke: scene.foreground, strokeWidth: 18, opacity: 0.78 },
        { type: "path", d: "M0 1455l80-90 55 90 70-72 52 72m510 0 65-88 55 88 70-65 48 65", fill: "none", stroke: scene.sparkle, strokeWidth: 8, opacity: 0.38 },
      );
      break;
    case "coral-reef":
      marks.push(
        { type: "path", d: "M0 1280 Q160 1190 320 1280 T640 1280 T960 1280 T1280 1280 V1500 H0Z", fill: scene.far, opacity: 0.5 },
        { type: "path", d: "M0 1400 Q180 1300 360 1400 T720 1400 T1080 1400 V1500 H0Z", fill: scene.foreground, opacity: 0.78 },
        { type: "path", d: "M160 1400V1250m0 65-55-55m55 28 52-62m340 170v-125m0 62-50-48m50 22 48-60m220 149v-145m0 62-50-44m50 22 54-58", fill: "none", stroke: scene.sparkle, strokeWidth: 16, opacity: 0.62 },
        { type: "circle", cx: 230, cy: 1135, r: 18, fill: scene.glow, opacity: 0.46 },
        { type: "circle", cx: 720, cy: 1185, r: 12, fill: scene.celestial, opacity: 0.48 },
        { type: "path", d: "M355 1190Q405 1155 455 1190Q405 1225 355 1190 M600 1080Q640 1050 680 1080Q640 1110 600 1080", fill: scene.sparkle, opacity: 0.45 },
      );
      break;
    case "swamp":
      marks.push(
        { type: "path", d: "M0 1110 Q180 1050 360 1110 T720 1110 T1080 1110 V1500 H0Z", fill: scene.far, opacity: 0.45 },
        { type: "path", d: "M0 1300 Q170 1225 340 1300 T680 1300 T1020 1300 V1500 H0Z", fill: scene.middle, opacity: 0.68 },
        { type: "path", d: "M120 1300V1010 M120 1125Q50 1085 40 1030 M120 1165Q195 1100 205 1045 M845 1305V965 M845 1085Q765 1050 755 990 M845 1120Q925 1055 950 990", fill: "none", stroke: scene.foreground, strokeWidth: 24, opacity: 0.82 },
        { type: "path", d: "M0 1360 Q180 1315 360 1360 T720 1360 T1080 1360 M0 1445 Q210 1390 420 1445 T840 1440 T1200 1445", fill: "none", stroke: scene.sparkle, strokeWidth: 8, opacity: 0.25 },
        { type: "circle", cx: 290, cy: 1190, r: 12, fill: scene.celestial, opacity: 0.48 },
        { type: "circle", cx: 690, cy: 1250, r: 8, fill: scene.celestial, opacity: 0.56 },
      );
      break;
    case "sky-isles":
      marks.push(
        { type: "ellipse", cx: 220, cy: 520, rx: 170, ry: 42, fill: scene.sparkle, opacity: 0.18 },
        { type: "ellipse", cx: 760, cy: 720, rx: 190, ry: 48, fill: scene.sparkle, opacity: 0.16 },
        { type: "path", d: "M100 1100 Q230 1000 360 1100 L320 1165 L145 1165Z M650 1250 Q780 1145 910 1250 L865 1320 L700 1320Z M370 820 Q455 750 540 820 L515 870 L400 870Z", fill: scene.far, opacity: 0.78 },
        { type: "path", d: "M145 1165 L170 1310 L290 1310 L320 1165 M700 1320 L730 1460 L840 1460 L865 1320 M400 870 L425 965 L500 965 L515 870", fill: scene.middle, opacity: 0.72 },
        { type: "path", d: "M0 1400 Q220 1320 440 1400 T880 1390 T1200 1400 V1500 H0Z", fill: scene.foreground, opacity: 0.8 },
        { type: "path", d: "M260 455q35-35 70 0m390 155q32-32 64 0", fill: "none", stroke: scene.celestial, strokeWidth: 8, opacity: 0.55 },
      );
      break;
  }
  return marks;
}
