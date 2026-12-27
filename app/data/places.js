/* Places you can edit by hand. Positions are UTM zone 32N: [east, north] in metres.
 * Heights, fairways and names were read from Kartverket's official sea chart in December 2026. */
window.PLACES = {
  // Shown in the From and To lists. The app moves each one to the nearest water it may use.
  harbours: [
    ['Haugesund', 286998, 6593279], ['Røvær', 279900, 6595900], ['Espevær', 284000, 6611400], ['Mosterhamn', 297700, 6623400],
    ['Leirvik', 304800, 6631500], ['Rubbestadneset', 292400, 6636900], ['Bekkjarvik', 288900, 6657700], ['Os', 304800, 6676300],
    ['Klokkarvik', 287800, 6681900], ['Bergen', 296479, 6701892]
  ],
  from: 'Haugesund', to: 'Bergen',

  // Everywhere else the route keeps 150 m from water charted under 5 m. In these checked main fairways 40 m is enough.
  // Lukksundet and the sound at Storebø are left out: they only fit with 25 m.
  fairways: [
    ['Haugesund north', 400, [[286998, 6593279], [286920, 6593792], [286400, 6594500], [286000, 6595600], [285800, 6596600]]],
    ['Stokksundet and Nyleia', 380, [[291500, 6639750], [290250, 6641250], [289375, 6643000], [288600, 6644000], [288360, 6644752], [288040, 6645472], [287840, 6646272], [287200, 6647392], [286400, 6648752], [286000, 6650272]]],
    ['Bekkjarviksundet', 350, [[287500, 6660900], [287840, 6660132], [288320, 6659292], [288680, 6658612], [289040, 6657652], [289600, 6656852], [290400, 6655900]]],
    ['Stolmasundet', 300, [[282400, 6655600], [282400, 6656500], [282440, 6657172], [282520, 6657972], [282760, 6658612], [282640, 6659252], [283000, 6660000]]],
    ['Vatlestraumen', 380, [[290040, 6692272], [290120, 6693632], [290040, 6694432], [289720, 6694992], [289200, 6695272], [288720, 6695392], [288680, 6695952], [288760, 6697072], [288760, 6698272], [288800, 6699072], [288920, 6699632], [289200, 6700272]]]
  ],

  // [name, clearance in metres, one end, other end]. Closed when the mast plus airGap needs more room than this.
  airGap: 1.5,
  bridges: [
    ['Stord bridge', 18, [298040, 6629320], [297760, 6628100]],
    ['Bømla bridge', 36, [295950, 6627640], [297030, 6627720]],
    ['Føyno causeway', 6, [297560, 6627880], [297960, 6628120]],
    ['Bekkjarvik bridge', 27, [288040, 6659020], [288560, 6659480]],
    ['Austevoll bridge', 28, [287520, 6668920], [288500, 6668520]],
    ['Stolma bridge', 30, [282260, 6657400], [282760, 6657440]],
    ['Lukksund bridge', 32, [316400, 6661440], [316760, 6661270]],
    ['Sotra bridge', 49, [288360, 6699110], [289020, 6699030]],
    ['Askøy bridge', 63, [291300, 6701960], [291680, 6701000]]
  ],

  // Named lines across the sounds. A route is described by the ones it crosses.
  passages: [
    ['West of Bømlo', [258000, 6631000], [283500, 6631000]],
    ['Bømlafjorden', [285250, 6610450], [287400, 6607200]],
    ['Stokksundet', [291500, 6636640], [294300, 6636640]],
    ['Langenuen', [304500, 6645240], [306500, 6645240]],
    ['Husnesfjorden', [307300, 6643900], [317600, 6641200]],
    ['Lukksundet', [316200, 6660300], [317100, 6660300]],
    ['Selbjørnsfjorden', [288600, 6651200], [288600, 6655000]],
    ['Bekkjarviksundet', [287900, 6658900], [288700, 6659600]],
    ['Stolmasundet', [282150, 6657250], [282850, 6657250]],
    ['Outside Austevoll', [258000, 6667000], [277800, 6667000]],
    ['West of Røvær', [258000, 6595500], [277200, 6595500]],
    ['East of Huftarøy', [293900, 6660600], [297600, 6660600]],
    ['Bjørnafjorden', [303000, 6664600], [303000, 6673000]],
    ['West of Sotra', [258000, 6690000], [274800, 6690000]],
    ['Hjeltefjorden', [277500, 6712000], [284500, 6712000]],
    ['Vatlestraumen', [289300, 6694200], [290700, 6694200]]
  ],

  /* Tidal streams in the narrow sounds, where the forecast is too coarse. From the pilot book, Den norske los (dnl.kartverket.no).
   * kn: strongest stream at spring tide, on top of the slow drift. 0 = as strong as in the forecast.
   * after: hours after high water in Bergen when it runs hardest the way the line goes (it runs hardest the other way about 6 hours later).
   * line: the middle of the sound. */
  springTide: 120,                                                       // rise and fall in Bergen at spring tide, cm
  streams: [
    // north on rising water, south on falling, turns at high and low water. The book says "several knots" at most: 2.5 is a guess, change it if you know better.
    { name: 'Vatlestraumen', kn: 2.5, after: -3.1, line: [[290060, 6692400], [290100, 6693700], [289960, 6694600], [289450, 6695150], [288780, 6695500], [288700, 6696100], [288760, 6697200], [288740, 6698400], [288700, 6699100]] },
    // hardest to the south 1 to 1.5 hours after high water
    { name: 'Stokksundet', kn: 0, after: 1.25, line: [[291600, 6639800], [292300, 6638200], [293100, 6636200], [293600, 6634300], [293900, 6632600], [294700, 6631100]] },
    // hardest to the south half an hour before high water
    { name: 'Nyleia', kn: 0, after: -0.5, line: [[286300, 6648900], [287200, 6647392], [287840, 6646272], [288400, 6644700], [289000, 6643300], [290250, 6641250], [291100, 6640300]] },
    // north on falling water, 3 to 4 knots at spring tide
    { name: 'Lukksundet', kn: 3.5, after: 3.1, line: [[317050, 6658000], [317000, 6659300], [316750, 6660000], [316550, 6660600], [316500, 6661200], [316550, 6661700], [316750, 6662300]] },
    // hardest to the south at high water, up to 5 knots at spring tide
    { name: 'Salhusstraumen', kn: 5, after: 0, line: [[288200, 6590700], [289000, 6589700], [289450, 6588800], [289550, 6588000], [289600, 6587300], [289650, 6586700]] }
  ],

  // Shown for routes that cross the named passage.
  notices: [
    { passage: 'Vatlestraumen', text: 'Work on the new Sotra bridge can close the fairway north of Vatlestraumen for periods. Check before you leave.', link: 'https://sotralink.no/sotraleden/' }
  ],

  // Map lettering: [name, east, north, kind, from which zoom]. w = water (slanted), l = land, t = town.
  labels: [
    ['Haugesund', 290300, 6591900, 't', 0], ['Bergen', 298800, 6700600, 't', 0], ['Leirvik', 304300, 6633400, 't', 1], ['Rubbestadneset', 290600, 6637300, 't', 2],
    ['Bekkjarvik', 287000, 6657900, 't', 2], ['Os', 304400, 6677900, 't', 1], ['Mosterhamn', 296000, 6624100, 't', 2], ['Espevær', 282500, 6611800, 't', 1], ['Røvær', 278700, 6595400, 't', 1],
    ['Fitjar', 294500, 6648000, 't', 2], ['Klokkarvik', 286300, 6682100, 't', 2], ['Husnes', 319000, 6639900, 't', 2],
    ['Bømlo', 286500, 6632600, 'l', 0], ['Stord', 299500, 6640000, 'l', 0], ['Tysnesøya', 309500, 6657500, 'l', 0], ['Huftarøy', 292300, 6663800, 'l', 1], ['Selbjørn', 286300, 6656900, 'l', 1], ['Stolmen', 280800, 6657300, 'l', 2],
    ['Reksteren', 299300, 6661200, 'l', 1], ['Sotra', 280600, 6687500, 'l', 0], ['Askøy', 286900, 6710200, 'l', 0], ['Karmøy', 284600, 6588200, 'l', 0], ['Utsira', 266000, 6581200, 'l', 0], ['Halsnøy', 319300, 6630500, 'l', 1], ['Holsnøy', 290300, 6717900, 'l', 1], ['Bjorøy', 288300, 6693200, 'l', 2], ['Huglo', 308700, 6640400, 'l', 2],
    ['Sletta', 283600, 6602200, 'w', 0], ['Bømlafjorden', 290500, 6612600, 'w', 0], ['Stokksundet', 292700, 6638300, 'w', 1], ['Sagvågsfjorden', 295700, 6630300, 'w', 2], ['Langenuen', 304600, 6647000, 'w', 0], ['Klosterfjorden', 311000, 6631500, 'w', 1], ['Husnesfjorden', 313200, 6642600, 'w', 1], ['Onarheimsfjorden', 314600, 6650000, 'w', 1],
    ['Selbjørnsfjorden', 284500, 6653000, 'w', 0], ['Møkstrafjorden', 284800, 6664700, 'w', 1], ['Bjørnafjorden', 306800, 6669300, 'w', 0], ['Korsfjorden', 286300, 6675700, 'w', 0], ['Fanafjorden', 292700, 6682900, 'w', 1], ['Raunefjorden', 289200, 6687600, 'w', 1], ['Vatlestraumen', 290200, 6695700, 'w', 2], ['Byfjorden', 294700, 6704300, 'w', 1], ['Hjeltefjorden', 278000, 6715500, 'w', 0], ['Lukksundet', 317000, 6659000, 'w', 1], ['Nyleia', 286600, 6648400, 'w', 2], ['Karmsundet', 290100, 6587600, 'w', 1]
  ]
};
