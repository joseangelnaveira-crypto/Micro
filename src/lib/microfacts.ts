// «Dato del día» de la portada: uno distinto cada día (rota por día del año).
export const MICRO_FACTS: string[] = [
  'Fleming descubrió la penicilina en 1928 al ver que un hongo (Penicillium) impedía el crecimiento de estafilococos en una placa.',
  'Las endosporas de Bacillus y Clostridium resisten el calor seco y la ebullición; por eso el autoclave trabaja a 121 °C y unos 15 psi.',
  'La tinción de Gram separa las bacterias por su pared: las grampositivas retienen el cristal violeta gracias a su gruesa capa de peptidoglucano.',
  'Mycobacterium tuberculosis se tiñe con Ziehl-Neelsen porque el ácido micólico de su pared la hace ácido-alcohol resistente.',
  'Helicobacter pylori sobrevive en el estómago porque su ureasa convierte la urea en amoníaco y neutraliza el ácido a su alrededor.',
  'La coagulasa distingue Staphylococcus aureus (positiva) del resto de estafilococos coagulasa negativos, como S. epidermidis.',
  'La catalasa separa estafilococos (positiva) de estreptococos (negativa): basta una gota de agua oxigenada sobre la colonia.',
  'Los priones no tienen ácidos nucleicos y resisten el autoclave estándar, por eso necesitan protocolos de descontaminación especiales.',
  'La viruela fue la primera enfermedad humana erradicada: la OMS lo declaró en 1980.',
  'Clostridioides difficile produce las toxinas A y B y causa colitis pseudomembranosa, sobre todo tras un tratamiento antibiótico.',
  'En agar MacConkey, E. coli fermenta la lactosa y forma colonias rosas; Salmonella y Shigella no la fermentan y quedan incoloras.',
  'Los plásmidos pueden pasar genes de resistencia a antibióticos de una bacteria a otra por conjugación.',
  'La resistencia a meticilina de MRSA se debe al gen mecA, que codifica una proteína fijadora de penicilina (PBP2a) con baja afinidad por los betalactámicos.',
  'Legionella pneumophila se cultiva en agar BCYE, que lleva cisteína y hierro porque la bacteria los necesita.',
  'Plasmodium vivax y P. ovale pueden quedar latentes en el hígado como hipnozoítos y provocar recaídas meses después.',
  'La tinta china deja ver la cápsula de Cryptococcus neoformans en el líquido cefalorraquídeo como un halo claro.',
  'El gato es el hospedador definitivo de Toxoplasma gondii: solo en él se completa el ciclo sexual del parásito.',
  'Candida albicans forma tubos germinales al incubarse en suero a 37 °C, una prueba rápida para identificarla.',
  'El virus de la gripe tiene el genoma en segmentos: si dos cepas infectan la misma célula, pueden reordenarlos y originar una cepa pandémica nueva.',
  'La fiebre reumática aparece tras una faringitis por Streptococcus pyogenes por una reacción cruzada entre antígenos bacterianos y tejidos propios.',
  'Bordetella pertussis necesita medios especiales como Bordet-Gengou o Regan-Lowe; no crece bien en agar sangre habitual.',
  'La toxina colérica activa de forma permanente la adenilato ciclasa de las células intestinales, y de ahí las diarreas «en agua de arroz».',
  'Treponema pallidum no se cultiva en los medios habituales de laboratorio: el diagnóstico es serológico o por microscopía de campo oscuro.',
  'La toxina tetánica bloquea neurotransmisores inhibidores y causa parálisis espástica; la botulínica bloquea la acetilcolina y causa parálisis flácida.',
  'Pseudomonas aeruginosa es oxidasa positiva, produce piocianina (pigmento azul-verdoso) y un olor dulzón que recuerda a la uva.',
  'Robert Koch identificó el bacilo de la tuberculosis en 1882 y formuló los postulados que llevan su nombre.',
  'Las Neisseria son diplococos gramnegativos oxidasa positivos; N. gonorrhoeae se cultiva en medios selectivos como Thayer-Martin.',
  'Los bacteriófagos los describieron Twort (1915) y d’Hérelle (1917); hoy se estudian como alternativa frente a bacterias multirresistentes.',
  'La PCR usa la Taq polimerasa, una enzima de Thermus aquaticus que aguanta las temperaturas de desnaturalización del ADN.',
  'Penicilinas y cefalosporinas matan a la bacteria porque inhiben la síntesis del peptidoglucano al unirse a las PBP.',
  'Los aminoglucósidos se unen a la subunidad ribosómica 30S; los macrólidos y el cloranfenicol, a la 50S.',
  'Las fluoroquinolonas inhiben la ADN girasa y la topoisomerasa IV, enzimas que necesita la bacteria para replicar su ADN.',
  'Los anaerobios estrictos no usan oxígeno: por eso el metronidazol, que se activa en ausencia de oxígeno, es eficaz contra ellos.',
];

export function factOfTheDay(date = new Date()): string {
  const start = new Date(date.getFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - start.getTime()) / 86_400_000);
  return MICRO_FACTS[((day % MICRO_FACTS.length) + MICRO_FACTS.length) % MICRO_FACTS.length];
}
