// Simon 2: 3D-Modelle 1:1 aus dem "3D Hex-Welten Studio" (Three.js r128) übernommen.
// Maße in Original-Einheiten (Feldradius 1.65). board3d.js setzt die Teile in die Simon-Karte.
// Erzeugt aus der Vorlage – Geometrien, Farben und Animationen bitte nicht von Hand "verschönern".
(() => {
  function LucaHexModels(THREE) {
    'use strict';
    let materials = {};
    let sharedGeos = {};
    let particleGroup = null;
    const particles = [];
    const treeList = [];
    const mineLanterns = [];
    const mineAnimations = [];
    const mineTmpVec = new THREE.Vector3();
    const wheatStalkData = [];
    let wheatStemInstanced = null, wheatHeadInstanced = null;
    const hutSmokeList = [];
    const hutFlags = [];
    const wallFlags = [];
    let hutGroup = null;
    const tempDummy = new THREE.Object3D();

  const HEX_RADIUS = 1.65;
  const SQRT3 = Math.sqrt(3);
  const GRID_RADIUS = 5;
  const SHEEP_MIN_DIST = 0.72;
  const RIVER_WATER_Y = 0.168;
  const HUT_BASE_Y = 0.24;
  const WALL_BASE_Y = 0.20;
  const WALL_HALF_EDGE = SQRT3 * 0.5 * HEX_RADIUS;

  // 6 Nachbar-Offsets exakt passend zu den Kanten 0..5 (Flat-Top)
  const HEX_NEIGHBORS = [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1]
  ];

  function hexKey(q, r) {
    return `${q},${r}`;
  }

  function parseHexKey(key) {
    const parts = key.split(',');
    return { q: parseInt(parts[0], 10), r: parseInt(parts[1], 10) };
  }

  function seededRandom(seed) {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
    return x - Math.floor(x);
  }

  function hexToWorld(q, r) {
    const x = HEX_RADIUS * (1.5 * q);
    const z = HEX_RADIUS * (SQRT3 * 0.5 * q + SQRT3 * r);
    return { x, z };
  }

  function worldToHex(x, z) {
    const fq = ((2 / 3) * x) / HEX_RADIUS;
    const fr = ((-1 / 3) * x + (SQRT3 / 3) * z) / HEX_RADIUS;
    const fs = -fq - fr;

    let rq = Math.round(fq);
    let rr = Math.round(fr);
    let rs = Math.round(fs);

    const dq = Math.abs(rq - fq);
    const dr = Math.abs(rr - fr);
    const ds = Math.abs(rs - fs);

    if (dq > dr && dq > ds) {
      rq = -rr - rs;
    } else if (dr > ds) {
      rr = -rq - rs;
    }
    return { q: rq, r: rr };
  }

  function hexDistance(q1, r1, q2, r2) {
    const dq = q1 - q2;
    const dr = r1 - r2;
    return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
  }

  function getHexCorners(cx, cz, radius = HEX_RADIUS) {
    const corners = [];
    for (let i = 0; i < 6; i++) {
      const angle = i * (Math.PI / 3);
      corners.push({
        x: cx + radius * Math.cos(angle),
        z: cz + radius * Math.sin(angle)
      });
    }
    return corners;
  }

  function distToSegment(px, pz, ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-8) return Math.hypot(px - ax, pz - az);
    let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }

  function meadowHillNoise(x, z) {
    const h1 = Math.sin(x * 0.62 + 0.4) * Math.cos(z * 0.58 - 0.3) * 0.11;
    const h2 = Math.sin(x * 0.85 - z * 0.72 + 1.2) * 0.055;
    const h3 = Math.cos(x * 1.45 + z * 1.35) * 0.022;
    return h1 + h2 + h3;
  }


  function createRiverWaterShaderMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(14, 24, 16).normalize() },
        uFogColor: { value: new THREE.Color(0x6b9a43) },
        uFogDensity: { value: 0.013 }
      },
      vertexShader: `
        attribute float aDepth;
            attribute float aVis;
            varying float vVis;
        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vFogDepth;
        uniform float uTime;

        void main() {
          vDepth = aDepth;
              vVis = aVis;
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);

          float waveMask = smoothstep(0.02, 0.16, aDepth);
          float swell =
            sin(worldPosition.x * 1.45 + uTime * 1.55) * 0.55 +
            cos(worldPosition.z * 1.35 - uTime * 1.25) * 0.45;
          worldPosition.y += swell * 0.011 * waveMask;

          vWorldPos = worldPosition.xyz;
          vec4 mvPosition = viewMatrix * worldPosition;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vFogDepth;

        uniform float uTime;
        uniform vec3 uSunDir;
          varying float vVis;
        uniform vec3 uFogColor;
        uniform float uFogDensity;

        vec2 hash22(vec2 p) {
          p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
          return fract(sin(p) * 43758.5453123);
        }

        float waterCaustic(vec2 uv, float t) {
          vec2 n = floor(uv);
          vec2 f = fract(uv);
          float md1 = 8.0;
          float md2 = 8.0;

          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 o = hash22(n + g);
              o = 0.5 + 0.40 * sin(t * 0.75 + 6.28318 * o);
              vec2 r = g + o - f;
              float d = dot(r, r);
              if (d < md1) {
                md2 = md1;
                md1 = d;
              } else if (d < md2) {
                md2 = d;
              }
            }
          }
          float edgeDist = sqrt(md2) - sqrt(md1);
          return 1.0 - smoothstep(0.01, 0.16, edgeDist);
        }

        void main() {
          if (vDepth < -0.002) discard;

          float depth = max(0.0, vDepth);
          vec2 xz = vWorldPos.xz;

          vec3 cSandGlow = vec3(0.55, 0.89, 0.87);
          vec3 cShallow  = vec3(0.24, 0.78, 0.90);
          vec3 cMid      = vec3(0.11, 0.58, 0.84);
          vec3 cDeep     = vec3(0.07, 0.41, 0.71);

          vec3 waterCol = mix(cSandGlow, cShallow, smoothstep(0.00, 0.07, depth));
          waterCol = mix(waterCol, cMid, smoothstep(0.06, 0.20, depth));
          waterCol = mix(waterCol, cDeep, smoothstep(0.18, 0.34, depth));

          float c1 = waterCaustic(xz * 0.62 + vec2(uTime * 0.06, uTime * 0.11), uTime);
          float c2 = waterCaustic(xz * 0.95 - vec2(uTime * 0.05, -uTime * 0.08), uTime * 0.85 + 2.1);
          float caustic = clamp(c1 * 0.62 + c2 * 0.38, 0.0, 1.0);
          float causticMask = smoothstep(0.025, 0.09, depth) * mix(1.0, 0.55, smoothstep(0.16, 0.34, depth));
          waterCol += vec3(0.55, 0.90, 1.0) * caustic * 0.19 * causticMask;

          float nx =
            cos(xz.x * 1.9 + uTime * 1.6) * 0.032 +
            cos((xz.x + xz.y) * 2.7 - uTime * 1.3) * 0.022;
          float nz =
            sin(xz.y * 1.8 - uTime * 1.4) * 0.032 +
            sin((xz.x - xz.y) * 2.5 + uTime * 1.1) * 0.022;
          vec3 N = normalize(vec3(nx, 1.0, nz));
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 H = normalize(uSunDir + V);

          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
          vec3 skyTint = vec3(0.76, 0.94, 1.0);
          waterCol = mix(waterCol, skyTint, fresnel * 0.26);

          float spec = pow(max(dot(N, H), 0.0), 76.0);
          float sparkle = spec * (0.45 + caustic * 0.75);
          waterCol += vec3(1.0, 0.99, 0.92) * sparkle * 0.55;

          float lapWave =
            sin(xz.x * 2.2 + xz.y * 2.0 - uTime * 2.1) * 0.009 +
            cos(xz.x * 3.6 - xz.y * 3.1 + uTime * 1.5) * 0.005;

          float shoreFoam = 1.0 - smoothstep(0.016, 0.044 + lapWave, depth);
          float rippleBand =
            smoothstep(0.056 + lapWave * 1.3, 0.072 + lapWave * 1.3, depth) *
            (1.0 - smoothstep(0.072 + lapWave * 1.3, 0.094 + lapWave * 1.3, depth));

          float foamTotal = clamp(shoreFoam * 0.92 + rippleBand * 0.30, 0.0, 1.0);
          waterCol = mix(waterCol, vec3(0.95, 0.99, 1.0), foamTotal);

          float alpha = smoothstep(0.0, 0.022, depth) * mix(0.78, 0.94, smoothstep(0.02, 0.24, depth));
          alpha = max(alpha, shoreFoam * 0.94 * smoothstep(0.0, 0.008, depth));

          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          waterCol *= vVis < 0.25 ? 0.12 : (vVis < 0.75 ? 0.55 : 1.0);
              waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(waterCol, alpha);
        }
      `,
      transparent: true,
      depthWrite: false
    });
  }

  // Abgerundete Bienenkorb-Geometrie für goldene Heuhaufen
  function createHaystackGeometry() {
    const pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.34, 0.12),
      new THREE.Vector2(0.31, 0.28),
      new THREE.Vector2(0.24, 0.43),
      new THREE.Vector2(0.13, 0.54),
      new THREE.Vector2(0.001, 0.58)
    ];
    return new THREE.LatheGeometry(pts, 18);
  }

  // Abgerundeter Mantel-Körper der Dorfbewohner-Figur
  function createVillagerTunicGeometry() {
    const pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.33, 0.0),
      new THREE.Vector2(0.31, 0.18),
      new THREE.Vector2(0.27, 0.36),
      new THREE.Vector2(0.20, 0.52),
      new THREE.Vector2(0.11, 0.62),
      new THREE.Vector2(0.001, 0.65)
    ];
    return new THREE.LatheGeometry(pts, 22);
  }

  // Exakte Flat-Top Hex-Basisgeometrie für die eigenständige 1-Kachel-Hütte
  function createFlatTopHexBaseGeometry(radius, height) {
    const corners = getHexCorners(0, 0, radius);
    const shape = new THREE.Shape();
    corners.forEach((c, i) => {
      if (i === 0) shape.moveTo(c.x, -c.z);
      else shape.lineTo(c.x, -c.z);
    });
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.028,
      bevelSegments: 2
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  // Dreieckige Giebelwand-Geometrie für die rote Hütte
  function createGableTriangleGeometry(width, height, depth) {
    const shape = new THREE.Shape();
    shape.moveTo(-width * 0.5, 0);
    shape.lineTo(width * 0.5, 0);
    shape.lineTo(0, height);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: false
    });
    geo.translate(0, 0, -depth * 0.5);
    return geo;
  }

  function initMaterials() {
    materials = {
      // Schafweide
      meadowTop: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.02,
        flatShading: false
      }),
      meadowSkirt: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.0,
        flatShading: false
      }),
      wool: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0 }),
      woolCream: new THREE.MeshStandardMaterial({ color: 0xf4f6f0, roughness: 0.92, metalness: 0.0 }),
      sheepFace: new THREE.MeshStandardMaterial({ color: 0x35312f, roughness: 0.72, metalness: 0.04 }),
      sheepLeg: new THREE.MeshStandardMaterial({ color: 0x2b2725, roughness: 0.8, metalness: 0.02 }),
      eyeWhite: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      eyePupil: new THREE.MeshBasicMaterial({ color: 0x111111 }),
      sheepShadow: new THREE.MeshBasicMaterial({
        color: 0x1d3b0b,
        transparent: true,
        opacity: 0.32,
        depthWrite: false
      }),
      woodFence: new THREE.MeshStandardMaterial({ color: 0x9c6b3b, roughness: 0.86, metalness: 0.02 }),
      woodFenceDark: new THREE.MeshStandardMaterial({ color: 0x7c5128, roughness: 0.9, metalness: 0.02 }),
      flowerYellow: new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.6 }),
      flowerWhite: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }),
      flowerCenter: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6 }),
      grassTuft: new THREE.MeshStandardMaterial({ color: 0x67a828, roughness: 0.88 }),

      // Wald-Biome
      forestTop: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.01,
        flatShading: false
      }),
      forestSkirt: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.0,
        flatShading: false
      }),
      treeTrunk: new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.9, metalness: 0.02 }),
      foliageDark: new THREE.MeshStandardMaterial({ color: 0x2d7a22, roughness: 0.78, metalness: 0.01 }),
      foliageMid: new THREE.MeshStandardMaterial({ color: 0x4aa32e, roughness: 0.76, metalness: 0.01 }),
      foliageLight: new THREE.MeshStandardMaterial({ color: 0x79c942, roughness: 0.72, metalness: 0.01 }),
      treeShadow: new THREE.MeshBasicMaterial({
        color: 0x152e08,
        transparent: true,
        opacity: 0.36,
        depthWrite: false
      }),
      mushroomCapRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55 }),
      mushroomStem: new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.85 }),
      forestRock: new THREE.MeshStandardMaterial({ color: 0x7d858c, roughness: 0.88, flatShading: true }),

      // Eisenberge & überarbeitete Minen
      ironTop: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.06,
        flatShading: false
      }),
      ironSkirt: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.05,
        flatShading: false
      }),
      ironPeak: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.08,
        flatShading: true
      }),
      ironBoulder: new THREE.MeshStandardMaterial({
        color: 0x8f99a3,
        roughness: 0.68,
        metalness: 0.28,
        flatShading: true
      }),
      mineWood: new THREE.MeshStandardMaterial({ color: 0x734b28, roughness: 0.86 }),
      mineWoodLight: new THREE.MeshStandardMaterial({ color: 0x91633a, roughness: 0.82 }),
      mineWoodDark: new THREE.MeshStandardMaterial({ color: 0x472d17, roughness: 0.92 }),
      mineCave: new THREE.MeshBasicMaterial({ color: 0x07080a }),
      mineShadow: new THREE.MeshBasicMaterial({
        color: 0x161b20,
        transparent: true,
        opacity: 0.44,
        depthWrite: false
      }),
      mineLantern: new THREE.MeshStandardMaterial({
        color: 0xffdf7e,
        emissive: 0xff9f1c,
        emissiveIntensity: 1.85,
        roughness: 0.18
      }),
      mineLanternGlow: new THREE.MeshBasicMaterial({
        color: 0xffb74d,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      mineLanternMetal: new THREE.MeshStandardMaterial({
        color: 0x262d35,
        roughness: 0.45,
        metalness: 0.78
      }),
      mineRailMetal: new THREE.MeshStandardMaterial({
        color: 0x64748b,
        roughness: 0.34,
        metalness: 0.8
      }),
      mineBumperRed: new THREE.MeshStandardMaterial({
        color: 0xb03a2e,
        roughness: 0.68,
        metalness: 0.18
      }),
      mineGravelPad: new THREE.MeshStandardMaterial({
        color: 0x525b64,
        roughness: 0.96,
        metalness: 0.02
      }),
      mineCartBody: new THREE.MeshStandardMaterial({
        color: 0x3b4654,
        roughness: 0.42,
        metalness: 0.68,
        flatShading: true
      }),
      mineCartRim: new THREE.MeshStandardMaterial({
        color: 0x242c36,
        roughness: 0.38,
        metalness: 0.78
      }),
      mineOreGlint: new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        emissive: 0x3b82f6,
        emissiveIntensity: 0.24,
        roughness: 0.26,
        metalness: 0.72,
        flatShading: true
      }),
      mineOrePileBase: new THREE.MeshStandardMaterial({
        color: 0x55606d,
        roughness: 0.82,
        metalness: 0.24,
        flatShading: true
      }),
      mineCliffRock: new THREE.MeshStandardMaterial({
        color: 0x5d6772,
        roughness: 0.88,
        metalness: 0.06,
        flatShading: true
      }),

      // Weizenfelder
      wheatTop: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.02,
        flatShading: false
      }),
      wheatSkirt: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.0,
        flatShading: false
      }),
      wheatStem: new THREE.MeshStandardMaterial({ color: 0xb68123, roughness: 0.86 }),
      wheatHead: new THREE.MeshStandardMaterial({ color: 0xf8dc72, roughness: 0.64 }),
      haystack: new THREE.MeshStandardMaterial({ color: 0xe6be53, roughness: 0.82 }),
      hayBand: new THREE.MeshStandardMaterial({ color: 0x9b6d1f, roughness: 0.9 }),
      haystackShadow: new THREE.MeshBasicMaterial({
        color: 0x5c3e0b,
        transparent: true,
        opacity: 0.36,
        depthWrite: false
      }),

      // Flüsse & Seen
      riverTop: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.02,
        flatShading: false
      }),
      riverSkirt: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
        flatShading: false
      }),
      riverWater: createRiverWaterShaderMaterial(),
      riverPebble: new THREE.MeshStandardMaterial({ color: 0x8d9599, roughness: 0.82, metalness: 0.05, flatShading: true }),
      riverPebbleLight: new THREE.MeshStandardMaterial({ color: 0xb7beb9, roughness: 0.78, metalness: 0.04, flatShading: true }),
      riverReedStem: new THREE.MeshStandardMaterial({ color: 0x4c8a2c, roughness: 0.85 }),
      riverCattail: new THREE.MeshStandardMaterial({ color: 0x6f4322, roughness: 0.9 }),
      lilyPad: new THREE.MeshStandardMaterial({ color: 0x45a035, roughness: 0.65 }),
      lilyFlower: new THREE.MeshStandardMaterial({ color: 0xfce7f3, roughness: 0.5 }),

      // Rote 1-Kachel-Hütte
      hutBaseTop: new THREE.MeshStandardMaterial({ color: 0x86be4e, roughness: 0.9, metalness: 0.01 }),
      hutBaseSkirt: new THREE.MeshStandardMaterial({ color: 0x4f7f23, roughness: 0.95, metalness: 0.0 }),
      hutCourtyard: new THREE.MeshStandardMaterial({ color: 0xc2ab84, roughness: 0.92, metalness: 0.0 }),
      hutStone: new THREE.MeshStandardMaterial({ color: 0x8c9298, roughness: 0.88, metalness: 0.05, flatShading: true }),
      hutWall: new THREE.MeshStandardMaterial({ color: 0xf4ead5, roughness: 0.85, metalness: 0.01 }),
      hutTimber: new THREE.MeshStandardMaterial({ color: 0x6d4525, roughness: 0.86, metalness: 0.02 }),
      hutRoofRed: new THREE.MeshStandardMaterial({ color: 0xd63031, roughness: 0.64, metalness: 0.04 }),
      hutRoofRedDark: new THREE.MeshStandardMaterial({ color: 0xa82020, roughness: 0.72, metalness: 0.05 }),
      hutWindowGlow: new THREE.MeshStandardMaterial({
        color: 0xffeba8,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.55,
        roughness: 0.25
      }),
      hutDoor: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.65, metalness: 0.05 }),
      hutGold: new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.3, metalness: 0.8 }),
      hutBarrel: new THREE.MeshStandardMaterial({ color: 0x8c5a30, roughness: 0.85 }),
      hutBarrelBand: new THREE.MeshStandardMaterial({ color: 0x3f4750, roughness: 0.5, metalness: 0.7 }),
      hutBush: new THREE.MeshStandardMaterial({ color: 0x4c9a2a, roughness: 0.82 }),
      hutSmoke: new THREE.MeshBasicMaterial({
        color: 0xf1f5f9,
        transparent: true,
        opacity: 0.65,
        depthWrite: false
      }),
      hutShadow: new THREE.MeshBasicMaterial({
        color: 0x1d3b0b,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      }),

      // Verbundene Steinmauer mit Zerstörungsstufen (0..3) & Einbruch-Bresche
      wallGroundTop: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.01,
        flatShading: false
      }),
      wallGroundSkirt: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.0,
        flatShading: false
      }),
      wallStone: new THREE.MeshStandardMaterial({ color: 0x9fa6ad, roughness: 0.88, metalness: 0.04, flatShading: true }),
      wallStoneAlt: new THREE.MeshStandardMaterial({ color: 0x899199, roughness: 0.90, metalness: 0.04, flatShading: true }),
      wallStoneLight: new THREE.MeshStandardMaterial({ color: 0xb8bec4, roughness: 0.84, metalness: 0.03, flatShading: true }),
      wallCoreDark: new THREE.MeshStandardMaterial({ color: 0x4a5159, roughness: 0.95, metalness: 0.02, flatShading: true }),
      wallCrack: new THREE.MeshBasicMaterial({ color: 0x1f2428 }),
      wallMortarDust: new THREE.MeshStandardMaterial({ color: 0xb6b2a6, roughness: 0.96, metalness: 0.0, flatShading: true }),
      wallTimber: new THREE.MeshStandardMaterial({ color: 0x6b4728, roughness: 0.88, metalness: 0.02 }),
      wallTimberBroken: new THREE.MeshStandardMaterial({ color: 0x52341b, roughness: 0.94, metalness: 0.01 }),
      wallShadow: new THREE.MeshBasicMaterial({
        color: 0x172909,
        transparent: true,
        opacity: 0.36,
        depthWrite: false
      }),

      // Dorfbewohner
      villagerBaseSide: new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55, metalness: 0.08 }),
      villagerBaseRim: new THREE.MeshStandardMaterial({ color: 0xf7cfd4, roughness: 0.45, metalness: 0.05 }),
      villagerBaseTop: new THREE.MeshStandardMaterial({ color: 0xe45757, roughness: 0.52, metalness: 0.04 }),
      villagerTunic: new THREE.MeshStandardMaterial({ color: 0xc92a2a, roughness: 0.58, metalness: 0.04 }),
      villagerBelt: new THREE.MeshStandardMaterial({ color: 0x563922, roughness: 0.85, metalness: 0.02 }),
      villagerSkin: new THREE.MeshStandardMaterial({ color: 0xf3cca7, roughness: 0.72, metalness: 0.0 }),
      villagerHat: new THREE.MeshStandardMaterial({ color: 0xe5bb5c, roughness: 0.75, metalness: 0.02 }),
      villagerHatRim: new THREE.MeshStandardMaterial({ color: 0xc49334, roughness: 0.82, metalness: 0.02 }),
      villagerEye: new THREE.MeshStandardMaterial({ color: 0x211915, roughness: 0.2, metalness: 0.05 }),
      villagerShadow: new THREE.MeshBasicMaterial({
        color: 0x1a300b,
        transparent: true,
        opacity: 0.36,
        depthWrite: false
      }),
      villagerSelectHex: new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.95
      }),
      pathDot: new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xd97706,
        emissiveIntensity: 0.55,
        roughness: 0.35
      }),
      pathGoalRing: new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide
      })
    };
  }

  function initSharedGeometries() {
    const shadowCircle = new THREE.CircleGeometry(1, 18);
    shadowCircle.rotateX(-Math.PI / 2);

    const villagerShadow = new THREE.CircleGeometry(0.95, 24);
    villagerShadow.rotateX(-Math.PI / 2);

    const villagerBaseRim = new THREE.TorusGeometry(0.90, 0.036, 10, 32);
    villagerBaseRim.rotateX(Math.PI / 2);

    const pathGoalRing = new THREE.RingGeometry(0.38, 0.54, 24);
    pathGoalRing.rotateX(-Math.PI / 2);

    const mineWheel = new THREE.CylinderGeometry(0.068, 0.068, 0.038, 12);
    mineWheel.rotateZ(Math.PI / 2);

    const hayBandLow = new THREE.TorusGeometry(0.325, 0.018, 6, 20);
    hayBandLow.rotateX(Math.PI / 2);

    const hayBandHigh = new THREE.TorusGeometry(0.295, 0.017, 6, 20);
    hayBandHigh.rotateX(Math.PI / 2);

    const wheatStem = new THREE.CylinderGeometry(0.011, 0.015, 0.44, 5);
    wheatStem.translate(0, 0.22, 0);

    const wheatHead = new THREE.SphereGeometry(0.04, 6, 6);
    wheatHead.scale(0.85, 2.5, 0.85);
    wheatHead.translate(0, 0.49, 0);

    const riverReedBlade = new THREE.ConeGeometry(0.016, 0.42, 4);
    riverReedBlade.translate(0, 0.21, 0);

    const riverCattailHead = new THREE.CylinderGeometry(0.026, 0.026, 0.13, 8);
    riverCattailHead.translate(0, 0.34, 0);

    const hutCourtyardPad = new THREE.CylinderGeometry(1.12, 1.18, 0.035, 18);
    const hutFlagShape = new THREE.Shape();
    hutFlagShape.moveTo(0, 0);
    hutFlagShape.lineTo(0.32, 0.075);
    hutFlagShape.lineTo(0, 0.15);
    hutFlagShape.closePath();
    const hutFlagGeo = new THREE.ShapeGeometry(hutFlagShape);

    sharedGeos = {
      sphereLow: new THREE.SphereGeometry(1, 8, 6),
      sphereHigh: new THREE.SphereGeometry(1, 14, 12),
      cylinder: new THREE.CylinderGeometry(1, 1, 1, 8),
      box: new THREE.BoxGeometry(1, 1, 1),
      dodeca: new THREE.DodecahedronGeometry(1, 0),
      shadowCircle,
      treeTrunk: new THREE.CylinderGeometry(0.085, 0.125, 0.62, 8),
      forestRock: new THREE.DodecahedronGeometry(0.14, 0),

      // Eisenberge & überarbeiteter Mineneingang
      mineGravelPad: new THREE.BoxGeometry(1.18, 0.028, 0.94),
      mineTunnelWall: new THREE.BoxGeometry(0.036, 0.45, 0.48),
      mineTunnelCeiling: new THREE.BoxGeometry(0.56, 0.036, 0.48),
      mineTunnelBack: new THREE.BoxGeometry(0.56, 0.47, 0.03),
      mineTunnelFloor: new THREE.BoxGeometry(0.52, 0.02, 0.48),
      minePillar: new THREE.BoxGeometry(0.10, 0.47, 0.115),
      mineStrut: new THREE.BoxGeometry(0.058, 0.20, 0.072),
      mineBeam: new THREE.BoxGeometry(0.84, 0.092, 0.145),
      mineAwning: new THREE.BoxGeometry(0.90, 0.042, 0.28),
      mineArch: new THREE.TorusGeometry(0.22, 0.036, 8, 18, Math.PI),
      mineTie: new THREE.BoxGeometry(0.45, 0.03, 0.068),
      mineRail: new THREE.BoxGeometry(0.036, 0.04, 1.02),
      mineBumperPost: new THREE.BoxGeometry(0.055, 0.21, 0.055),
      mineBumperBar: new THREE.BoxGeometry(0.48, 0.075, 0.06),
      mineRockSlab: new THREE.DodecahedronGeometry(0.32, 0),
      mineLanternHook: new THREE.BoxGeometry(0.016, 0.065, 0.016),
      mineLanternCap: new THREE.CylinderGeometry(0.02, 0.052, 0.032, 8),
      mineLanternGlass: new THREE.CylinderGeometry(0.034, 0.032, 0.066, 8),
      mineLanternBase: new THREE.CylinderGeometry(0.044, 0.046, 0.018, 8),
      mineLanternHalo: new THREE.SphereGeometry(0.115, 10, 8),
      mineCartChassis: new THREE.BoxGeometry(0.30, 0.045, 0.41),
      mineCartAxle: new THREE.CylinderGeometry(0.018, 0.018, 0.36, 8),
      mineCartBox: new THREE.BoxGeometry(0.34, 0.20, 0.42),
      mineCartRim: new THREE.BoxGeometry(0.385, 0.034, 0.465),
      mineWheel,
      mineOreChunk: new THREE.IcosahedronGeometry(0.072, 0),
      mineOreMound: new THREE.DodecahedronGeometry(0.21, 0),
      mineBinPost: new THREE.BoxGeometry(0.058, 0.19, 0.058),
      mineBinPlankSide: new THREE.BoxGeometry(0.04, 0.125, 0.56),
      mineBinPlankEnd: new THREE.BoxGeometry(0.44, 0.125, 0.04),
      mineCrate: new THREE.BoxGeometry(0.18, 0.16, 0.18),
      minePropLog: new THREE.CylinderGeometry(0.038, 0.038, 0.32, 6),
      ironBoulder: new THREE.IcosahedronGeometry(0.24, 0),

      // Weizenfeld
      haystack: createHaystackGeometry(),
      hayBandLow,
      hayBandHigh,
      wheatStem,
      wheatHead,

      // Fluss & Ufer-Deko
      riverPebble: new THREE.DodecahedronGeometry(0.085, 0),
      riverReedBlade,
      riverCattailHead,
      lilyPad: new THREE.CylinderGeometry(0.14, 0.14, 0.016, 14, 1, false, 0.25, Math.PI * 1.85),
      lilyBlossom: new THREE.DodecahedronGeometry(0.042, 0),

      // Rote 1-Kachel-Hütte
      hutBase: createFlatTopHexBaseGeometry(HEX_RADIUS * 0.94, 0.19),
      hutCourtyardPad,
      hutFoundation: new THREE.BoxGeometry(1.16, 0.14, 0.96),
      hutBody: new THREE.BoxGeometry(1.06, 0.62, 0.86),
      hutGable: createGableTriangleGeometry(1.06, 0.56, 0.86),
      hutRoofSlope: new THREE.BoxGeometry(0.84, 0.09, 1.12),
      hutRoofRidge: new THREE.BoxGeometry(0.13, 0.10, 1.14),
      hutTimberCorner: new THREE.BoxGeometry(0.065, 0.64, 0.065),
      hutTimberBeam: new THREE.BoxGeometry(1.09, 0.055, 0.89),
      hutDoor: new THREE.BoxGeometry(0.24, 0.41, 0.05),
      hutDoorStep: new THREE.BoxGeometry(0.32, 0.05, 0.18),
      hutDoorKnob: new THREE.SphereGeometry(0.022, 8, 8),
      hutWindowFrame: new THREE.BoxGeometry(0.21, 0.21, 0.045),
      hutWindowPane: new THREE.BoxGeometry(0.16, 0.16, 0.052),
      hutShutter: new THREE.BoxGeometry(0.065, 0.21, 0.04),
      hutChimney: new THREE.BoxGeometry(0.20, 0.54, 0.20),
      hutChimneyCap: new THREE.BoxGeometry(0.26, 0.06, 0.26),
      hutFlagPole: new THREE.CylinderGeometry(0.016, 0.02, 0.62, 6),
      hutFlag: hutFlagGeo,
      hutBarrel: new THREE.CylinderGeometry(0.10, 0.09, 0.21, 10),
      hutBarrelBand: new THREE.CylinderGeometry(0.105, 0.105, 0.024, 10),
      hutLog: new THREE.CylinderGeometry(0.038, 0.038, 0.26, 6),
      hutStoneStep: new THREE.CylinderGeometry(0.11, 0.12, 0.025, 8),
      hutBush: new THREE.DodecahedronGeometry(0.13, 0),
      hutSmokePuff: new THREE.SphereGeometry(0.085, 8, 8),

      // Steinmauer & Bastionsturm
      wallTowerBase: new THREE.CylinderGeometry(0.60, 0.66, 0.20, 8),
      wallTowerBody: new THREE.CylinderGeometry(0.55, 0.59, 1.04, 8),
      wallTowerCornice: new THREE.CylinderGeometry(0.61, 0.56, 0.13, 8),
      wallTowerTopDeck: new THREE.CylinderGeometry(0.52, 0.52, 0.05, 8),
      wallTowerCore: new THREE.CylinderGeometry(0.42, 0.48, 0.62, 8),
      wallMerlon: new THREE.BoxGeometry(0.22, 0.22, 0.17),
      wallRubbleBlock: new THREE.DodecahedronGeometry(0.12, 0),
      wallBrickChunk: new THREE.BoxGeometry(0.16, 0.11, 0.14),
      wallFlagPole: new THREE.CylinderGeometry(0.018, 0.022, 0.72, 6),
      wallPlank: new THREE.BoxGeometry(0.09, 0.032, 0.52),

      // Dorfbewohner & Pfad-Vorschau
      villagerShadow,
      villagerBaseSide: new THREE.CylinderGeometry(0.92, 0.96, 0.12, 32),
      villagerBaseRim,
      villagerBaseTop: new THREE.CylinderGeometry(0.88, 0.88, 0.02, 32),
      villagerTunic: createVillagerTunicGeometry(),
      villagerBelt: new THREE.CylinderGeometry(0.318, 0.326, 0.068, 24),
      villagerHead: new THREE.SphereGeometry(0.22, 18, 16),
      villagerHatBrim: new THREE.CylinderGeometry(0.24, 0.39, 0.045, 24),
      villagerHatTop: new THREE.CylinderGeometry(0.11, 0.24, 0.16, 24),
      pathGoalRing,
      pathDot: new THREE.SphereGeometry(0.13, 12, 10)
    };
  }


  function createTree3D(seed, scaleMult = 1.0) {
    const group = new THREE.Group();

    const shadow = new THREE.Mesh(sharedGeos.shadowCircle, materials.treeShadow);
    shadow.scale.set(0.46, 1, 0.42);
    shadow.position.set(0.06, 0.016, 0.06);
    group.add(shadow);

    const trunk = new THREE.Mesh(sharedGeos.treeTrunk, materials.treeTrunk);
    trunk.position.y = 0.29;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    const crownPivot = new THREE.Group();
    crownPivot.position.y = 0.50;
    group.add(crownPivot);

    const puffs = [
      { x: -0.14, y: 0.12, z: 0.08,  r: 0.25, mat: materials.foliageDark },
      { x:  0.15, y: 0.12, z: 0.09,  r: 0.24, mat: materials.foliageMid },
      { x:  0.00, y: 0.14, z: -0.14, r: 0.25, mat: materials.foliageDark },
      { x:  0.00, y: 0.26, z: 0.00,  r: 0.31, mat: materials.foliageMid },
      { x: -0.09, y: 0.44, z: 0.05,  r: 0.22, mat: materials.foliageMid },
      { x:  0.08, y: 0.46, z: -0.04, r: 0.20, mat: materials.foliageLight },
      { x:  0.00, y: 0.62, z: 0.00,  r: 0.16, mat: materials.foliageLight }
    ];
    crownPivot.rotation.y = seededRandom(seed + 13) * Math.PI * 2;

    puffs.forEach((p) => {
      const m = new THREE.Mesh(sharedGeos.sphereHigh, p.mat);
      m.position.set(p.x, p.y, p.z);
      m.scale.set(p.r * 1.04, p.r * 0.96, p.r * 1.02);
      m.castShadow = true;
      m.receiveShadow = true;
      crownPivot.add(m);
    });

    group.scale.setScalar(scaleMult);
    return { group, crownPivot };
  }


  function createSnowMountainGeometry(radius, height, sides, snowRatio, seed) {
    const geo = new THREE.ConeGeometry(radius, height, sides, 3);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      const vy = pos.getY(i) + height * 0.5;
      let vz = pos.getZ(i);

      const hNorm = Math.max(0, Math.min(1, vy / height));
      if (hNorm > 0.04 && hNorm < 0.96) {
        const ang = Math.atan2(vz, vx);
        const ridge = 0.84 + seededRandom(seed + Math.round(ang * 10) * 17 + Math.round(hNorm * 5) * 31) * 0.32;
        const flare = 1.0 + (1.0 - hNorm) * 0.14;
        vx *= ridge * flare;
        vz *= ridge * flare;
      }
      pos.setXYZ(i, vx, vy, vz);
    }

    const nonIdx = geo.toNonIndexed();
    const nonPos = nonIdx.attributes.position;
    const nonCols = [];
    const cSnow = new THREE.Color(0xf1f5f9);
    const cSnowShade = new THREE.Color(0xcbd5e1);
    const cRockHigh = new THREE.Color(0x6f7c88);
    const cRockMid = new THREE.Color(0x525d68);
    const cRockBase = new THREE.Color(0x3b444e);

    for (let i = 0; i < nonPos.count; i += 3) {
      const avgH = (nonPos.getY(i) + nonPos.getY(i + 1) + nonPos.getY(i + 2)) / (3 * height);
      const jitter = (seededRandom(seed + i * 7) - 0.5) * 0.08;
      const hTest = avgH + jitter;

      let col = cRockBase;
      if (hTest >= snowRatio + 0.08) col = cSnow;
      else if (hTest >= snowRatio) col = cSnowShade;
      else if (hTest >= snowRatio * 0.62) col = cRockHigh;
      else if (hTest >= snowRatio * 0.28) col = cRockMid;

      for (let k = 0; k < 3; k++) {
        nonCols.push(col.r, col.g, col.b);
      }
    }
    nonIdx.setAttribute('color', new THREE.Float32BufferAttribute(nonCols, 3));
    nonIdx.computeVertexNormals();
    geo.dispose();
    return nonIdx;
  }

  function carveMountainClearance(geo, peakPos, peakRotY, mineOriginX, mineOriginZ, dirX, dirZ) {
    const pos = geo.attributes.position;
    const cosR = Math.cos(peakRotY);
    const sinR = Math.sin(peakRotY);
    const rightX = dirZ;
    const rightZ = -dirX;
    let changed = false;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);

      const wx = peakPos.x + vx * cosR + vz * sinR;
      const wz = peakPos.z - vx * sinR + vz * cosR;

      const dx = wx - mineOriginX;
      const dz = wz - mineOriginZ;
      const lx = dx * rightX + dz * rightZ;
      const lz = dx * dirX + dz * dirZ;

      let targetLz = lz;
      if (vy < 0.72 && Math.abs(lx) < 0.46 && lz > -0.44 && lz < 1.38) {
        targetLz = -0.44;
      } else if (vy < 0.96 && lx > -0.68 && lx < 0.96 && lz > -0.06 && lz < 1.38) {
        targetLz = -0.06;
      }

      if (targetLz !== lz) {
        const newDx = lx * rightX + targetLz * dirX;
        const newDz = lx * rightZ + targetLz * dirZ;
        const relX = mineOriginX + newDx - peakPos.x;
        const relZ = mineOriginZ + newDz - peakPos.z;
        pos.setX(i, relX * cosR - relZ * sinR);
        pos.setZ(i, relX * sinR + relZ * cosR);
        changed = true;
      }
    }

    if (changed) {
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }

  function createMainMineEntrance3D(seed, chainIndex = 0) {
    const g = new THREE.Group();

    const pad = new THREE.Mesh(sharedGeos.mineGravelPad, materials.mineGravelPad);
    pad.position.set(0.16, 0.014, 0.42);
    pad.receiveShadow = true;
    g.add(pad);

    const shadow = new THREE.Mesh(sharedGeos.shadowCircle, materials.mineShadow);
    shadow.scale.set(0.62, 1, 0.56);
    shadow.position.set(0.06, 0.029, 0.34);
    g.add(shadow);

    const rockDefs = [
      [-0.62, 0.28, -0.02, 0.90, 1.15, 0.98, 0.22],
      [ 0.62, 0.28, -0.02, 0.90, 1.15, 0.98, -0.25],
      [-0.56, 0.64, -0.24, 0.95, 0.95, 0.96, 0.48],
      [ 0.56, 0.64, -0.24, 0.95, 0.95, 0.96, -0.42],
      [ 0.00, 0.84, -0.14, 2.08, 0.86, 1.02, 0.14]
    ];
    rockDefs.forEach(([rx, ry, rz, sx, sy, sz, rotY], idx) => {
      const slab = new THREE.Mesh(sharedGeos.mineRockSlab, materials.mineCliffRock);
      slab.position.set(rx, ry, rz);
      slab.scale.set(sx, sy, sz);
      slab.rotation.set(idx * 0.3, rotY, idx * 0.2);
      slab.castShadow = true;
      slab.receiveShadow = true;
      g.add(slab);
    });

    const leftWall = new THREE.Mesh(sharedGeos.mineTunnelWall, materials.mineCave);
    leftWall.position.set(-0.265, 0.225, -0.16);
    g.add(leftWall);

    const rightWall = new THREE.Mesh(sharedGeos.mineTunnelWall, materials.mineCave);
    rightWall.position.set(0.265, 0.225, -0.16);
    g.add(rightWall);

    const ceiling = new THREE.Mesh(sharedGeos.mineTunnelCeiling, materials.mineCave);
    ceiling.position.set(0, 0.435, -0.16);
    g.add(ceiling);

    const backWall = new THREE.Mesh(sharedGeos.mineTunnelBack, materials.mineCave);
    backWall.position.set(0, 0.225, -0.39);
    g.add(backWall);

    const tunnelFloor = new THREE.Mesh(sharedGeos.mineTunnelFloor, materials.mineCave);
    tunnelFloor.position.set(0, 0.015, -0.16);
    g.add(tunnelFloor);

    [-0.295, 0.295].forEach((px, idx) => {
      const pillar = new THREE.Mesh(sharedGeos.minePillar, materials.mineWood);
      pillar.position.set(px, 0.235, 0.10);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      g.add(pillar);

      const strut = new THREE.Mesh(sharedGeos.mineStrut, materials.mineWoodDark);
      strut.position.set(px * 0.72, 0.37, 0.105);
      strut.rotation.z = idx === 0 ? -0.78 : 0.78;
      strut.castShadow = true;
      g.add(strut);
    });

    const lintel = new THREE.Mesh(sharedGeos.mineBeam, materials.mineWoodLight);
    lintel.position.set(0, 0.475, 0.11);
    lintel.castShadow = true;
    lintel.receiveShadow = true;
    g.add(lintel);

    const awning = new THREE.Mesh(sharedGeos.mineAwning, materials.mineWoodDark);
    awning.position.set(0, 0.545, 0.145);
    awning.rotation.x = 0.24;
    awning.castShadow = true;
    awning.receiveShadow = true;
    g.add(awning);

    const innerArch = new THREE.Mesh(sharedGeos.mineArch, materials.mineWood);
    innerArch.position.set(0, 0.21, 0.085);
    innerArch.castShadow = true;
    g.add(innerArch);

    const lanternPivot = new THREE.Group();
    lanternPivot.position.set(-0.22, 0.45, 0.21);
    g.add(lanternPivot);

    const hook = new THREE.Mesh(sharedGeos.mineLanternHook, materials.mineLanternMetal);
    hook.position.y = -0.032;
    lanternPivot.add(hook);

    const cap = new THREE.Mesh(sharedGeos.mineLanternCap, materials.mineLanternMetal);
    cap.position.y = -0.072;
    lanternPivot.add(cap);

    const glass = new THREE.Mesh(sharedGeos.mineLanternGlass, materials.mineLantern);
    glass.position.y = -0.118;
    lanternPivot.add(glass);

    const lBase = new THREE.Mesh(sharedGeos.mineLanternBase, materials.mineLanternMetal);
    lBase.position.y = -0.158;
    lanternPivot.add(lBase);

    const halo = new THREE.Mesh(sharedGeos.mineLanternHalo, materials.mineLanternGlow.clone());
    halo.position.y = -0.118;
    lanternPivot.add(halo);

    mineLanterns.push({
      pivot: lanternPivot,
      glass,
      halo,
      phase: seededRandom(seed) * 6.28
    });

    for (let t = 0; t < 7; t++) {
      const tie = new THREE.Mesh(sharedGeos.mineTie, materials.mineWoodDark);
      tie.position.set(0, 0.034, -0.08 + t * 0.15);
      tie.receiveShadow = true;
      g.add(tie);
    }
    [-0.165, 0.165].forEach((rx) => {
      const rail = new THREE.Mesh(sharedGeos.mineRail, materials.mineRailMetal);
      rail.position.set(rx, 0.056, 0.34);
      rail.castShadow = true;
      rail.receiveShadow = true;
      g.add(rail);
    });

    [-0.165, 0.165].forEach((bx) => {
      const bPost = new THREE.Mesh(sharedGeos.mineBumperPost, materials.mineWoodDark);
      bPost.position.set(bx, 0.125, 0.82);
      bPost.rotation.x = 0.22;
      bPost.castShadow = true;
      g.add(bPost);
    });
    const bBar = new THREE.Mesh(sharedGeos.mineBumperBar, materials.mineBumperRed);
    bBar.position.set(0, 0.195, 0.80);
    bBar.castShadow = true;
    g.add(bBar);

    const crate = new THREE.Mesh(sharedGeos.mineCrate, materials.mineWoodLight);
    crate.position.set(-0.42, 0.105, 0.36);
    crate.rotation.y = 0.28;
    crate.castShadow = true;
    crate.receiveShadow = true;
    g.add(crate);

    [
      [-0.41, 0.055, 0.62],
      [-0.41, 0.055, 0.70],
      [-0.41, 0.118, 0.66]
    ].forEach(([lx, ly, lz]) => {
      const log = new THREE.Mesh(sharedGeos.minePropLog, materials.mineWood);
      log.rotation.z = Math.PI * 0.5;
      log.rotation.y = 0.14;
      log.position.set(lx, ly, lz);
      log.castShadow = true;
      g.add(log);
    });

    const binCenterX = 0.56;
    const binCenterZ = 0.50;
    const binGroup = new THREE.Group();
    binGroup.position.set(binCenterX, 0.028, binCenterZ);
    g.add(binGroup);

    [
      [-0.22, -0.26],
      [ 0.22, -0.26],
      [-0.22,  0.26],
      [ 0.22,  0.26]
    ].forEach(([px, pz]) => {
      const post = new THREE.Mesh(sharedGeos.mineBinPost, materials.mineWoodDark);
      post.position.set(px, 0.095, pz);
      post.castShadow = true;
      binGroup.add(post);
    });
    const backPlank = new THREE.Mesh(sharedGeos.mineBinPlankEnd, materials.mineWood);
    backPlank.position.set(0, 0.075, -0.26);
    backPlank.castShadow = true;
    backPlank.receiveShadow = true;
    binGroup.add(backPlank);

    const frontPlank = new THREE.Mesh(sharedGeos.mineBinPlankEnd, materials.mineWood);
    frontPlank.position.set(0, 0.075, 0.26);
    frontPlank.castShadow = true;
    frontPlank.receiveShadow = true;
    binGroup.add(frontPlank);

    const outerPlank = new THREE.Mesh(sharedGeos.mineBinPlankSide, materials.mineWoodLight);
    outerPlank.position.set(0.22, 0.075, 0);
    outerPlank.castShadow = true;
    outerPlank.receiveShadow = true;
    binGroup.add(outerPlank);

    const pileMound = new THREE.Mesh(sharedGeos.mineOreMound, materials.mineOrePileBase);
    pileMound.position.set(0.01, 0.04, 0);
    pileMound.castShadow = true;
    pileMound.receiveShadow = true;
    binGroup.add(pileMound);

    const pileChunks = [];
    const pileCoords = [
      [-0.08, 0.08, -0.10, 0.95],
      [ 0.08, 0.08, -0.09, 1.05],
      [-0.06, 0.08,  0.11, 0.92],
      [ 0.09, 0.08,  0.10, 1.00],
      [ 0.00, 0.13, -0.02, 1.15],
      [-0.10, 0.14,  0.03, 0.88],
      [ 0.09, 0.15,  0.02, 0.94],
      [-0.02, 0.18,  0.09, 0.90],
      [ 0.01, 0.19, -0.09, 0.86],
      [ 0.03, 0.23,  0.01, 1.02],
      [-0.05, 0.24, -0.03, 0.82],
      [ 0.00, 0.28,  0.02, 0.92]
    ];
    pileCoords.forEach(([ox, oy, oz, os], idx) => {
      const chunk = new THREE.Mesh(
        sharedGeos.mineOreChunk,
        idx % 2 === 0 ? materials.mineOreGlint : materials.ironBoulder
      );
      chunk.position.set(ox, oy, oz);
      chunk.rotation.set(idx * 0.8, idx * 1.3, idx * 0.5);
      chunk.castShadow = true;
      chunk.receiveShadow = true;
      binGroup.add(chunk);
      pileChunks.push({ mesh: chunk, baseScale: os, threshold: idx / pileCoords.length });
    });

    const cartRoot = new THREE.Group();
    cartRoot.position.set(0, 0.075, 0.50);
    g.add(cartRoot);

    const chassis = new THREE.Mesh(sharedGeos.mineCartChassis, materials.mineCartRim);
    chassis.position.y = 0.085;
    chassis.castShadow = true;
    cartRoot.add(chassis);

    const wheels = [];
    [-0.14, 0.14].forEach((wz) => {
      const axle = new THREE.Mesh(sharedGeos.mineCartAxle, materials.mineCartRim);
      axle.rotation.z = Math.PI * 0.5;
      axle.position.set(0, 0.068, wz);
      cartRoot.add(axle);

      [-0.165, 0.165].forEach((wx) => {
        const wheel = new THREE.Mesh(sharedGeos.mineWheel, materials.mineCartRim);
        wheel.position.set(wx, 0.068, wz);
        wheel.castShadow = true;
        cartRoot.add(wheel);
        wheels.push(wheel);
      });
    });

    const bucketPivot = new THREE.Group();
    bucketPivot.position.set(0.115, 0.115, 0);
    cartRoot.add(bucketPivot);

    const bucketBody = new THREE.Mesh(sharedGeos.mineCartBox, materials.mineCartBody);
    bucketBody.position.set(-0.115, 0.10, 0);
    bucketBody.castShadow = true;
    bucketBody.receiveShadow = true;
    bucketPivot.add(bucketBody);

    const bucketRim = new THREE.Mesh(sharedGeos.mineCartRim, materials.mineCartRim);
    bucketRim.position.set(-0.115, 0.205, 0);
    bucketRim.castShadow = true;
    bucketPivot.add(bucketRim);

    const oreLoadGroup = new THREE.Group();
    oreLoadGroup.position.set(-0.115, 0.20, 0);
    bucketPivot.add(oreLoadGroup);

    const oreLoadPositions = [
      [ 0.00, 0.055,  0.00, 1.15],
      [-0.09, 0.038,  0.08, 0.90],
      [ 0.09, 0.038, -0.07, 0.96],
      [-0.06, 0.042, -0.10, 0.84],
      [ 0.07, 0.042,  0.10, 0.86]
    ];
    oreLoadPositions.forEach(([ox, oy, oz, os], idx) => {
      const chunk = new THREE.Mesh(
        sharedGeos.mineOreChunk,
        idx % 2 === 0 ? materials.mineOreGlint : materials.ironBoulder
      );
      chunk.scale.setScalar(os);
      chunk.position.set(ox, oy, oz);
      chunk.rotation.set(idx * 0.9, idx * 1.4, idx * 0.4);
      chunk.castShadow = true;
      oreLoadGroup.add(chunk);
    });

    const fallingChunks = [];
    for (let f = 0; f < 6; f++) {
      const fc = new THREE.Mesh(
        sharedGeos.mineOreChunk,
        f % 2 === 0 ? materials.mineOreGlint : materials.ironBoulder
      );
      fc.visible = false;
      fc.castShadow = true;
      g.add(fc);
      fallingChunks.push({
        mesh: fc,
        active: false,
        spawned: false,
        triggerAt: 0.18 + f * 0.11,
        t: 0,
        dur: 0.46,
        sx: 0.34,
        sy: 0.28,
        sz: 0.50,
        ex: binCenterX,
        ey: 0.16,
        ez: binCenterZ,
        arcH: 0.14
      });
    }

    const initialPhase = chainIndex === 0 ? 'exit' : (chainIndex % 2 === 0 ? 'mining' : 'exit');
    const animObj = {
      root: g,
      cartRoot,
      wheels,
      bucketPivot,
      oreLoadGroup,
      pileMound,
      pileChunks,
      fallingChunks,
      binCenterX,
      binCenterZ,
      phase: initialPhase,
      timer: chainIndex === 0 ? 0.45 : seededRandom(seed + 19) * 1.4,
      cartZ: initialPhase === 'exit' ? 0.06 : -0.34,
      pileFill: 0.38,
      targetPileDrain: false,
      dustTimer: 0.25,
      seed
    };

    applyOrePileVisual(animObj);
    mineAnimations.push(animObj);
    return g;
  }

  function applyOrePileVisual(anim) {
    const f = Math.max(0.05, Math.min(1.0, anim.pileFill));
    anim.pileMound.scale.set(0.65 + f * 0.45, 0.30 + f * 0.72, 0.72 + f * 0.44);
    anim.pileMound.position.y = 0.02 + f * 0.075;

    for (let i = 0; i < anim.pileChunks.length; i++) {
      const pc = anim.pileChunks[i];
      const local = (f - pc.threshold * 0.85) / 0.18;
      if (local <= 0) {
        pc.mesh.visible = false;
      } else {
        pc.mesh.visible = true;
        pc.mesh.scale.setScalar(pc.baseScale * Math.min(1.0, local));
      }
    }
  }


  function createHaystack3D() {
    const g = new THREE.Group();

    const shadow = new THREE.Mesh(sharedGeos.shadowCircle, materials.haystackShadow);
    shadow.scale.set(0.40, 1, 0.38);
    shadow.position.set(0.04, 0.014, 0.04);
    g.add(shadow);

    const body = new THREE.Mesh(sharedGeos.haystack, materials.haystack);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const b1 = new THREE.Mesh(sharedGeos.hayBandLow, materials.hayBand);
    b1.position.y = 0.16;
    g.add(b1);

    const b2 = new THREE.Mesh(sharedGeos.hayBandHigh, materials.hayBand);
    b2.position.y = 0.28;
    g.add(b2);

    return g;
  }


  function createRedHut3D(q, r) {
    const seed = q * 167 + r * 359;
    const root = new THREE.Group();
    const { x: cx, z: cz } = hexToWorld(q, r);
    root.position.set(cx, 0, cz);

    const baseMesh = new THREE.Mesh(sharedGeos.hutBase, [materials.hutBaseTop, materials.hutBaseSkirt]);
    baseMesh.position.y = 0.02;
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    root.add(baseMesh);

    const yard = new THREE.Mesh(sharedGeos.hutCourtyardPad, materials.hutCourtyard);
    yard.position.set(0, HUT_BASE_Y - 0.005, 0.08);
    yard.receiveShadow = true;
    root.add(yard);

    const houseShadow = new THREE.Mesh(sharedGeos.shadowCircle, materials.hutShadow);
    houseShadow.scale.set(0.76, 1, 0.64);
    houseShadow.position.set(0.08, HUT_BASE_Y + 0.014, 0.04);
    root.add(houseShadow);

    const cottage = new THREE.Group();
    cottage.position.set(0, HUT_BASE_Y, -0.10);
    root.add(cottage);

    const foundation = new THREE.Mesh(sharedGeos.hutFoundation, materials.hutStone);
    foundation.position.y = 0.07;
    foundation.castShadow = true;
    foundation.receiveShadow = true;
    cottage.add(foundation);

    const body = new THREE.Mesh(sharedGeos.hutBody, materials.hutWall);
    body.position.y = 0.45;
    body.castShadow = true;
    body.receiveShadow = true;
    cottage.add(body);

    [
      [-0.515, 0.45, -0.415],
      [ 0.515, 0.45, -0.415],
      [-0.515, 0.45,  0.415],
      [ 0.515, 0.45,  0.415]
    ].forEach(([tx, ty, tz]) => {
      const post = new THREE.Mesh(sharedGeos.hutTimberCorner, materials.hutTimber);
      post.position.set(tx, ty, tz);
      post.castShadow = true;
      cottage.add(post);
    });

    const topBeam = new THREE.Mesh(sharedGeos.hutTimberBeam, materials.hutTimber);
    topBeam.position.y = 0.745;
    topBeam.castShadow = true;
    cottage.add(topBeam);

    const gable = new THREE.Mesh(sharedGeos.hutGable, materials.hutWall);
    gable.position.y = 0.76;
    gable.castShadow = true;
    gable.receiveShadow = true;
    cottage.add(gable);

    [-1, 1].forEach((side) => {
      const slope = new THREE.Mesh(sharedGeos.hutRoofSlope, materials.hutRoofRed);
      slope.position.set(side * 0.34, 1.04, 0);
      slope.rotation.z = -side * 0.80;
      slope.castShadow = true;
      slope.receiveShadow = true;
      cottage.add(slope);
    });

    const ridge = new THREE.Mesh(sharedGeos.hutRoofRidge, materials.hutRoofRedDark);
    ridge.position.y = 1.335;
    ridge.castShadow = true;
    cottage.add(ridge);

    const step = new THREE.Mesh(sharedGeos.hutDoorStep, materials.hutStone);
    step.position.set(0, 0.04, 0.50);
    step.receiveShadow = true;
    cottage.add(step);

    const door = new THREE.Mesh(sharedGeos.hutDoor, materials.hutDoor);
    door.position.set(0, 0.345, 0.435);
    door.castShadow = true;
    cottage.add(door);

    const knob = new THREE.Mesh(sharedGeos.hutDoorKnob, materials.hutGold);
    knob.position.set(0.075, 0.34, 0.468);
    cottage.add(knob);

    function addWindow(wx, wy, wz, rotY) {
      const wg = new THREE.Group();
      wg.position.set(wx, wy, wz);
      wg.rotation.y = rotY;

      const frame = new THREE.Mesh(sharedGeos.hutWindowFrame, materials.hutTimber);
      wg.add(frame);

      const pane = new THREE.Mesh(sharedGeos.hutWindowPane, materials.hutWindowGlow);
      pane.position.z = 0.008;
      wg.add(pane);

      [-0.145, 0.145].forEach((sx) => {
        const shutter = new THREE.Mesh(sharedGeos.hutShutter, materials.hutRoofRed);
        shutter.position.set(sx, 0, 0.012);
        shutter.castShadow = true;
        wg.add(shutter);
      });
      cottage.add(wg);
    }
    addWindow(-0.31, 0.49, 0.432, 0);
    addWindow(0.31, 0.49, 0.432, 0);
    addWindow(0.532, 0.49, 0, Math.PI * 0.5);
    addWindow(-0.532, 0.49, 0, -Math.PI * 0.5);

    const chimney = new THREE.Mesh(sharedGeos.hutChimney, materials.hutStone);
    chimney.position.set(-0.30, 1.24, -0.24);
    chimney.castShadow = true;
    cottage.add(chimney);

    const cap = new THREE.Mesh(sharedGeos.hutChimneyCap, materials.hutRoofRedDark);
    cap.position.set(-0.30, 1.52, -0.24);
    cap.castShadow = true;
    cottage.add(cap);

    for (let s = 0; s < 3; s++) {
      const puff = new THREE.Mesh(sharedGeos.hutSmokePuff, materials.hutSmoke.clone());
      const basePos = new THREE.Vector3(-0.30, 1.58, -0.24);
      puff.position.copy(basePos);
      cottage.add(puff);
      hutSmokeList.push({
        mesh: puff,
        baseX: basePos.x,
        baseY: basePos.y,
        baseZ: basePos.z,
        progress: s / 3 + seededRandom(seed + s * 17) * 0.25,
        speed: 0.34 + seededRandom(seed + s * 31) * 0.1
      });
    }

    const pole = new THREE.Mesh(sharedGeos.hutFlagPole, materials.hutTimber);
    pole.position.set(0.36, 1.60, 0.36);
    pole.castShadow = true;
    cottage.add(pole);

    const flagMat = materials.hutRoofRed.clone();
    flagMat.side = THREE.DoubleSide;
    const flagMesh = new THREE.Mesh(sharedGeos.hutFlag, flagMat);
    flagMesh.position.set(0.36, 1.73, 0.36);
    cottage.add(flagMesh);
    hutFlags.push({ mesh: flagMesh, phase: seededRandom(seed + 47) * 6.28 });

    [
      [0, 0.62],
      [0.05, 0.86]
    ].forEach(([stx, stz]) => {
      const st = new THREE.Mesh(sharedGeos.hutStoneStep, materials.hutStone);
      st.position.set(stx, HUT_BASE_Y + 0.015, stz);
      st.receiveShadow = true;
      root.add(st);
    });

    const barrel = new THREE.Mesh(sharedGeos.hutBarrel, materials.hutBarrel);
    barrel.position.set(0.72, HUT_BASE_Y + 0.105, 0.10);
    barrel.castShadow = true;
    root.add(barrel);

    [0.05, 0.16].forEach((by) => {
      const band = new THREE.Mesh(sharedGeos.hutBarrelBand, materials.hutBarrelBand);
      band.position.set(0.72, HUT_BASE_Y + by, 0.10);
      root.add(band);
    });

    [
      [-0.74, 0.04, 0.02],
      [-0.74, 0.04, 0.10],
      [-0.74, 0.105, 0.06]
    ].forEach(([lx, ly, lz]) => {
      const log = new THREE.Mesh(sharedGeos.hutLog, materials.hutTimber);
      log.rotation.z = Math.PI * 0.5;
      log.rotation.y = 0.25;
      log.position.set(lx, HUT_BASE_Y + ly, lz);
      log.castShadow = true;
      root.add(log);
    });

    [
      [-0.84, -0.45, 1.0],
      [0.86, -0.40, 0.85],
      [-0.64, 0.68, 0.72]
    ].forEach(([bx, bz, bs], idx) => {
      const bush = new THREE.Mesh(sharedGeos.hutBush, idx % 2 === 0 ? materials.hutBush : materials.foliageMid);
      bush.scale.set(bs * 1.15, bs * 0.85, bs);
      bush.position.set(bx, HUT_BASE_Y + 0.09 * bs, bz);
      bush.castShadow = true;
      root.add(bush);
    });

    return root;
  }


  function updateHutAnimations(dt, elapsed) {
    for (let i = 0; i < hutSmokeList.length; i++) {
      const sm = hutSmokeList[i];
      sm.progress = (sm.progress + dt * sm.speed) % 1.0;
      const p = sm.progress;
      sm.mesh.position.set(
        sm.baseX + Math.sin(elapsed * 1.5 + i) * 0.08 + p * 0.28,
        sm.baseY + p * 0.85,
        sm.baseZ - p * 0.14
      );
      const sc = 0.65 + p * 1.65;
      sm.mesh.scale.setScalar(sc);
      sm.mesh.material.opacity = Math.sin(p * Math.PI) * 0.62;
    }

    for (let i = 0; i < hutFlags.length; i++) {
      const fl = hutFlags[i];
      fl.mesh.rotation.y = Math.sin(elapsed * 4.5 + fl.phase) * 0.28;
    }

    for (let i = 0; i < wallFlags.length; i++) {
      const fl = wallFlags[i];
      fl.mesh.rotation.y = fl.baseRotY + Math.sin(elapsed * 4.2 + fl.phase) * 0.24;
    }
  }

  // =======================================================================
  // 5G. AUTO-VERBINDENDE 3D-STEINMAUERN & 4 ZERSTÖRUNGSSTUFEN (0..3)
  // =======================================================================
  function buildRubblePile(parent, radius, count, seed, yOffset = 0, heavy = false) {
    // Flacher Mörtel- & Schutt-Hügel am Fuß der Mauer/Bresche
    const mound = new THREE.Mesh(sharedGeos.dodeca, materials.wallMortarDust);
    mound.scale.set(radius * 1.05, heavy ? 0.24 : 0.12, radius * 0.92);
    mound.position.set(0, yOffset + (heavy ? 0.08 : 0.03), 0);
    mound.castShadow = true;
    mound.receiveShadow = true;
    parent.add(mound);

    for (let i = 0; i < count; i++) {
      const ang = seededRandom(seed + i * 19) * Math.PI * 2;
      const dist = Math.sqrt(seededRandom(seed + i * 37)) * radius;
      const isBrick = i % 3 === 0;
      const mat = i % 4 === 0 ? materials.wallStoneLight : (i % 2 === 0 ? materials.wallStone : materials.wallStoneAlt);
      const rock = new THREE.Mesh(isBrick ? sharedGeos.wallBrickChunk : sharedGeos.wallRubbleBlock, mat);
      const sc = (heavy ? 0.72 : 0.45) + seededRandom(seed + i * 53) * (heavy ? 0.75 : 0.45);
      rock.scale.set(sc * (0.85 + seededRandom(seed + i * 11) * 0.4), sc * 0.75, sc);
      rock.position.set(
        Math.cos(ang) * dist,
        yOffset + 0.05 * sc + (1 - dist / (radius + 0.01)) * (heavy ? 0.14 : 0.05),
        Math.sin(ang) * dist
      );
      rock.rotation.set(
        seededRandom(seed + i * 71) * Math.PI,
        ang,
        seededRandom(seed + i * 89) * Math.PI
      );
      rock.castShadow = true;
      rock.receiveShadow = true;
      parent.add(rock);
    }
  }

  function addWallQuaderDecor(parent, zStart, zEnd, height, seed, cracked = false) {
    const len = Math.max(0.15, zEnd - zStart);
    const rows = Math.max(1, Math.floor(height / 0.28));
    for (let row = 0; row < rows; row++) {
      const y = 0.20 + row * 0.26;
      if (y > height - 0.08) break;
      const z = zStart + len * (0.25 + seededRandom(seed + row * 17) * 0.5);
      const side = row % 2 === 0 ? 1 : -1;
      const stone = new THREE.Mesh(sharedGeos.box, row % 2 === 0 ? materials.wallStoneLight : materials.wallStoneAlt);
      stone.scale.set(0.06, 0.14, 0.26 + seededRandom(seed + row * 31) * 0.12);
      stone.position.set(side * 0.305, y, z);
      stone.castShadow = true;
      parent.add(stone);

      if (cracked && row >= 0) {
        const crack = new THREE.Mesh(sharedGeos.box, materials.wallCrack);
        crack.scale.set(0.02, 0.28 + seededRandom(seed + row * 41) * 0.18, 0.032);
        crack.position.set(side * 0.312, y + 0.08, z + 0.06);
        crack.rotation.x = (seededRandom(seed + row * 59) - 0.5) * 0.7;
        parent.add(crack);
      }
    }
  }

  function buildWallArm3D(parent, edgeIndex, length, dmg, neighborDmg, seed) {
    const arm = new THREE.Group();
    const [dq, dr] = HEX_NEIGHBORS[edgeIndex];
    const np = hexToWorld(dq, dr);
    arm.rotation.y = Math.atan2(np.x, np.z);

    const wallThickness = 0.58;
    const baseHeight = 0.18;
    const fullHeight = 0.88;

    if (dmg === 3) {
      // EINGEBROCHENE BRESCHE: Innen komplett eingestürzt, nur gezackter Abbruch-Stumpf am Nachbarrand!
      const stumpLen = Math.min(length * 0.48, 0.56);
      const stumpStart = length - stumpLen;
      const neighborHigh = neighborDmg <= 1;
      const stumpH = neighborHigh ? 0.56 : (neighborDmg === 2 ? 0.38 : 0.20);

      // Flacher Schutt-Teppich durch den ganzen Arm
      const lowDebris = new THREE.Group();
      lowDebris.position.set(0, 0, length * 0.42);
      buildRubblePile(lowDebris, 0.48, 9, seed + 13, 0, false);
      arm.add(lowDebris);

      // Gezackter Mauerstumpf direkt an der Kante zum Nachbarn
      const steps = 3;
      for (let s = 0; s < steps; s++) {
        const frac = (s + 1) / steps;
        const segZ = stumpStart + (s + 0.5) * (stumpLen / steps);
        const segH = Math.max(0.18, stumpH * (0.35 + frac * 0.65) + (seededRandom(seed + s * 29) - 0.5) * 0.12);
        const seg = new THREE.Mesh(
          sharedGeos.box,
          s === 0 ? materials.wallCoreDark : (s % 2 === 0 ? materials.wallStone : materials.wallStoneAlt)
        );
        seg.scale.set(wallThickness * (0.86 + frac * 0.14), segH, (stumpLen / steps) + 0.04);
        seg.position.set(0, segH * 0.5, segZ);
        seg.castShadow = true;
        seg.receiveShadow = true;
        arm.add(seg);
      }

      // Gebrochene schräg herausragende Holzbohlen am Einbruchrand
      for (let p = 0; p < 2; p++) {
        const plank = new THREE.Mesh(sharedGeos.wallPlank, materials.wallTimberBroken);
        plank.position.set((p === 0 ? -0.14 : 0.12), 0.18 + p * 0.08, stumpStart - 0.14);
        plank.rotation.set(0.32 + p * 0.18, (p === 0 ? -0.25 : 0.30), (p === 0 ? 0.18 : -0.22));
        plank.castShadow = true;
        arm.add(plank);
      }
      parent.add(arm);
      return;
    }

    const effectiveH = dmg === 2 ? 0.50 : fullHeight;
    const coreH = dmg === 2 ? 0.44 : effectiveH - 0.06;

    // 1. Sockel / Fundament
    const plinth = new THREE.Mesh(sharedGeos.box, materials.wallStoneAlt);
    plinth.scale.set(wallThickness + 0.14, baseHeight, length + 0.06);
    plinth.position.set(0, baseHeight * 0.5, length * 0.5);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    arm.add(plinth);

    // 2. Hauptmauer-Körper (bei Stufe 2 abgesenkt mit freigelegtem dunklem Kern!)
    const body = new THREE.Mesh(sharedGeos.box, dmg === 2 ? materials.wallCoreDark : materials.wallStone);
    body.scale.set(wallThickness, effectiveH, length + 0.04);
    body.position.set(0, effectiveH * 0.5, length * 0.5);
    body.castShadow = true;
    body.receiveShadow = true;
    arm.add(body);

    // Äußere erhaltene Quader-Verkleidung (links/rechts)
    if (dmg === 2) {
      [-1, 1].forEach((side) => {
        const shell = new THREE.Mesh(sharedGeos.box, materials.wallStone);
        shell.scale.set(0.11, coreH * 0.85, length * 0.90);
        shell.position.set(side * (wallThickness * 0.46), coreH * 0.42, length * 0.5);
        shell.castShadow = true;
        shell.receiveShadow = true;
        arm.add(shell);
      });

      // Unebene abgebrochene Stein-Krone + herausragende Balken
      for (let k = 0; k < 5; k++) {
        const gz = 0.22 + (k / 4) * (length - 0.36);
        const lump = new THREE.Mesh(
          sharedGeos.wallRubbleBlock,
          k % 2 === 0 ? materials.wallStoneLight : materials.wallStoneAlt
        );
        const ls = 0.95 + seededRandom(seed + k * 23) * 0.55;
        lump.scale.set(ls * 1.3, ls * 0.85, ls * 1.1);
        lump.position.set((seededRandom(seed + k * 13) - 0.5) * 0.30, effectiveH + 0.04, gz);
        lump.rotation.set(k * 0.7, k * 1.2, 0.3);
        lump.castShadow = true;
        arm.add(lump);
      }

      const beam = new THREE.Mesh(sharedGeos.wallPlank, materials.wallTimberBroken);
      beam.position.set(0.06, effectiveH + 0.06, length * 0.45);
      beam.rotation.set(0.28, 0.42, -0.22);
      beam.castShadow = true;
      arm.add(beam);

      const rubbleSide = new THREE.Group();
      rubbleSide.position.set(0.42, 0, length * 0.52);
      buildRubblePile(rubbleSide, 0.36, 6, seed + 61, 0, false);
      arm.add(rubbleSide);

      const rubbleSide2 = new THREE.Group();
      rubbleSide2.position.set(-0.40, 0, length * 0.44);
      buildRubblePile(rubbleSide2, 0.32, 5, seed + 79, 0, false);
      arm.add(rubbleSide2);
    } else {
      // Wehrgang aus Holz (Stufe 0 & 1)
      const walk = new THREE.Mesh(sharedGeos.box, materials.wallTimber);
      walk.scale.set(wallThickness - 0.08, 0.06, length + 0.04);
      walk.position.set(0, effectiveH + 0.025, length * 0.5);
      walk.receiveShadow = true;
      arm.add(walk);

      // Brüstung & Zinnen beidseitig
      [-1, 1].forEach((side) => {
        const parapet = new THREE.Mesh(sharedGeos.box, materials.wallStoneLight);
        parapet.scale.set(0.14, 0.14, length + 0.04);
        parapet.position.set(side * (wallThickness * 0.42), effectiveH + 0.09, length * 0.5);
        parapet.castShadow = true;
        arm.add(parapet);

        const merlonCount = Math.max(2, Math.round(length / 0.44));
        for (let m = 0; m < merlonCount; m++) {
          const mz = 0.24 + (m / merlonCount) * (length - 0.24);
          const skipMerlon = dmg === 1 && seededRandom(seed + m * 17 + (side > 0 ? 9 : 0)) < 0.36;
          if (skipMerlon) continue;

          const merlon = new THREE.Mesh(sharedGeos.wallMerlon, materials.wallStoneLight);
          merlon.scale.set(0.75, 0.85, 0.92);
          merlon.position.set(side * (wallThickness * 0.42), effectiveH + 0.22, mz);
          if (dmg === 1 && seededRandom(seed + m * 31) > 0.55) {
            merlon.rotation.set(0.18, 0.12, side * -0.18);
            merlon.position.y -= 0.03;
          }
          merlon.castShadow = true;
          arm.add(merlon);
        }
      });

      if (dmg === 1) {
        const rubble = new THREE.Group();
        rubble.position.set(0.38, 0, length * 0.56);
        buildRubblePile(rubble, 0.26, 4, seed + 47, 0, false);
        arm.add(rubble);
      }
    }

    // Quader-Relief & dunkle Risse auf beiden Seitenflächen
    addWallQuaderDecor(arm, 0.12, length - 0.08, effectiveH, seed + 5, dmg >= 1);

    // Falls der direkte Nachbar komplett eingebrochen ist (Stufe 3), ausgefranste Bruchkante ansetzen!
    if (neighborDmg === 3 && dmg < 3) {
      for (let b = 0; b < 4; b++) {
        const brk = new THREE.Mesh(
          sharedGeos.wallRubbleBlock,
          b % 2 === 0 ? materials.wallCoreDark : materials.wallStoneAlt
        );
        brk.scale.set(0.85 + seededRandom(seed + b * 19) * 0.5, 0.9, 0.85);
        brk.position.set(
          (seededRandom(seed + b * 23) - 0.5) * 0.36,
          0.24 + b * 0.14,
          length - 0.04
        );
        brk.castShadow = true;
        arm.add(brk);
      }
    }

    parent.add(arm);
  }

  function buildWallTowerOrHub3D(parent, connectedEdges, dmg, seed) {
    const isStraight = connectedEdges.length === 2 && Math.abs(connectedEdges[1] - connectedEdges[0]) === 3;

    if (isStraight) {
      // Gerades Zwischenstück (nahtlose Verbindung ohne dicken Eckturm)
      if (dmg === 3) {
        buildRubblePile(parent, 0.72, 16, seed + 101, 0, true);
        // Gesplitterte Balken & umgefallene Fahnenstange in der Bresche
        for (let p = 0; p < 3; p++) {
          const plank = new THREE.Mesh(sharedGeos.wallPlank, materials.wallTimberBroken);
          plank.position.set((p - 1) * 0.24, 0.20 + p * 0.03, (seededRandom(seed + p * 17) - 0.5) * 0.32);
          plank.rotation.set(0.18 - p * 0.08, p * 1.15, (p - 1) * 0.18);
          plank.castShadow = true;
          parent.add(plank);
        }
        const pole = new THREE.Mesh(sharedGeos.wallFlagPole, materials.wallTimberBroken);
        pole.position.set(0.28, 0.20, 0.18);
        pole.rotation.set(1.25, 0.4, 0.55);
        pole.castShadow = true;
        parent.add(pole);
      } else if (dmg === 2) {
        buildRubblePile(parent, 0.54, 10, seed + 107, 0, false);
      }
      return;
    }

    // 8-eckiger Bastionsturm (Einzel-Kachel, Ende, Ecke oder Kreuzung)
    if (dmg === 3) {
      // Vollständig eingestürzter Turm -> niedriger gezackter Mauerring + großer Schuttberg + gefallene Fahne
      const lowRing = new THREE.Mesh(sharedGeos.wallTowerBase, materials.wallCoreDark);
      lowRing.scale.set(1.02, 1.35, 1.02);
      lowRing.position.y = 0.135;
      lowRing.castShadow = true;
      lowRing.receiveShadow = true;
      parent.add(lowRing);

      for (let s = 0; s < 6; s++) {
        const ang = (s / 6) * Math.PI * 2 + seededRandom(seed + s * 17) * 0.4;
        const h = 0.26 + seededRandom(seed + s * 31) * 0.34;
        const shard = new THREE.Mesh(
          sharedGeos.box,
          s % 2 === 0 ? materials.wallStone : materials.wallStoneAlt
        );
        shard.scale.set(0.28, h, 0.26);
        shard.position.set(Math.cos(ang) * 0.48, h * 0.5, Math.sin(ang) * 0.48);
        shard.rotation.set((seededRandom(seed + s) - 0.5) * 0.25, -ang, (seededRandom(seed + s + 5) - 0.5) * 0.25);
        shard.castShadow = true;
        shard.receiveShadow = true;
        parent.add(shard);
      }

      buildRubblePile(parent, 0.80, 18, seed + 131, 0, true);

      // Umgefallene Fahnenstange mit rotem Fähnchen auf dem Schutt
      const poleGroup = new THREE.Group();
      poleGroup.position.set(0.18, 0.24, 0.16);
      poleGroup.rotation.set(1.18, 0.65, 0.32);
      const pole = new THREE.Mesh(sharedGeos.wallFlagPole, materials.wallTimberBroken);
      pole.position.y = 0.32;
      pole.castShadow = true;
      poleGroup.add(pole);

      const flagMat = materials.hutRoofRed.clone();
      flagMat.side = THREE.DoubleSide;
      const flagMesh = new THREE.Mesh(sharedGeos.hutFlag, flagMat);
      flagMesh.position.set(0, 0.52, 0);
      poleGroup.add(flagMesh);
      parent.add(poleGroup);
      return;
    }

    // Sockel
    const base = new THREE.Mesh(sharedGeos.wallTowerBase, materials.wallStoneAlt);
    base.position.y = 0.10;
    base.castShadow = true;
    base.receiveShadow = true;
    parent.add(base);

    if (dmg === 2) {
      // Halb eingestürzter Turm mit schräger Abbruchkante & freigelegtem Kern
      const lowBody = new THREE.Mesh(sharedGeos.wallTowerCore, materials.wallCoreDark);
      lowBody.scale.set(1.22, 1.0, 1.22);
      lowBody.position.y = 0.44;
      lowBody.castShadow = true;
      lowBody.receiveShadow = true;
      parent.add(lowBody);

      for (let m = 0; m < 7; m++) {
        const ang = (m / 7) * Math.PI * 2;
        const sh = 0.35 + seededRandom(seed + m * 23) * 0.58;
        const seg = new THREE.Mesh(sharedGeos.box, m % 2 === 0 ? materials.wallStone : materials.wallStoneAlt);
        seg.scale.set(0.28, sh, 0.22);
        seg.position.set(Math.cos(ang) * 0.46, sh * 0.5 + 0.10, Math.sin(ang) * 0.46);
        seg.rotation.y = -ang + Math.PI * 0.5;
        seg.castShadow = true;
        parent.add(seg);
      }

      for (let p = 0; p < 3; p++) {
        const plank = new THREE.Mesh(sharedGeos.wallPlank, materials.wallTimberBroken);
        plank.position.set((p - 1) * 0.18, 0.72 + p * 0.04, 0.04);
        plank.rotation.set(0.36, p * 0.9, -0.25 + p * 0.16);
        plank.castShadow = true;
        parent.add(plank);
      }

      buildRubblePile(parent, 0.74, 12, seed + 149, 0, false);

      // Schief hängende Fahne
      const pole = new THREE.Mesh(sharedGeos.wallFlagPole, materials.wallTimber);
      pole.position.set(-0.18, 0.98, -0.10);
      pole.rotation.set(0.28, 0.2, 0.42);
      pole.castShadow = true;
      parent.add(pole);

      const flagMat = materials.hutRoofRed.clone();
      flagMat.side = THREE.DoubleSide;
      const flagMesh = new THREE.Mesh(sharedGeos.hutFlag, flagMat);
      flagMesh.position.set(-0.32, 1.24, -0.02);
      flagMesh.rotation.z = -0.35;
      parent.add(flagMesh);
      wallFlags.push({ mesh: flagMesh, baseRotY: 0.2, phase: seededRandom(seed + 71) * 6.28 });
      return;
    }

    // Vollständiger bzw. rissiger (Stufe 0 / 1) 8-eckiger Bastionsturm
    const body = new THREE.Mesh(sharedGeos.wallTowerBody, materials.wallStone);
    body.position.y = 0.70;
    body.castShadow = true;
    body.receiveShadow = true;
    parent.add(body);

    const cornice = new THREE.Mesh(sharedGeos.wallTowerCornice, materials.wallStoneLight);
    cornice.position.y = 1.24;
    cornice.castShadow = true;
    cornice.receiveShadow = true;
    parent.add(cornice);

    const deck = new THREE.Mesh(sharedGeos.wallTowerTopDeck, materials.wallTimber);
    deck.position.y = 1.30;
    deck.receiveShadow = true;
    parent.add(deck);

    // Schießscharten (dunkle senkrechte Schlitze)
    for (let s = 0; s < 4; s++) {
      const ang = s * (Math.PI * 0.5) + Math.PI * 0.25;
      const slit = new THREE.Mesh(sharedGeos.box, materials.wallCrack);
      slit.scale.set(0.055, 0.28, 0.055);
      slit.position.set(Math.cos(ang) * 0.555, 0.80, Math.sin(ang) * 0.555);
      slit.rotation.y = -ang;
      parent.add(slit);
    }

    // 8 Zinnen rund um die Turmkrone
    for (let m = 0; m < 8; m++) {
      if (dmg === 1 && seededRandom(seed + m * 17) < 0.32) continue;
      const ang = (m / 8) * Math.PI * 2;
      const merlon = new THREE.Mesh(sharedGeos.wallMerlon, materials.wallStoneLight);
      merlon.position.set(Math.cos(ang) * 0.51, 1.40, Math.sin(ang) * 0.51);
      merlon.rotation.y = -ang + Math.PI * 0.5;
      if (dmg === 1 && seededRandom(seed + m * 31) > 0.6) {
        merlon.rotation.x = 0.20;
        merlon.position.y -= 0.03;
      }
      merlon.castShadow = true;
      merlon.receiveShadow = true;
      parent.add(merlon);
    }

    if (dmg === 1) {
      for (let c = 0; c < 3; c++) {
        const ang = seededRandom(seed + c * 43) * Math.PI * 2;
        const crack = new THREE.Mesh(sharedGeos.box, materials.wallCrack);
        crack.scale.set(0.03, 0.42, 0.025);
        crack.position.set(Math.cos(ang) * 0.575, 0.58 + c * 0.14, Math.sin(ang) * 0.575);
        crack.rotation.set(0.2, -ang, 0.25);
        parent.add(crack);
      }
      buildRubblePile(parent, 0.72, 6, seed + 163, 0, false);
    }

    // Wehende rote Turmfahne
    const pole = new THREE.Mesh(sharedGeos.wallFlagPole, materials.wallTimber);
    pole.position.set(0.24, 1.66, 0.20);
    pole.castShadow = true;
    parent.add(pole);

    const flagMat = materials.hutRoofRed.clone();
    flagMat.side = THREE.DoubleSide;
    const flagMesh = new THREE.Mesh(sharedGeos.hutFlag, flagMat);
    flagMesh.position.set(0.24, 1.84, 0.20);
    parent.add(flagMesh);
    wallFlags.push({ mesh: flagMesh, baseRotY: 0, phase: seededRandom(seed + 83) * 6.28 });
  }


  function createHexSelectOutlineMesh() {
    const outerCorners = getHexCorners(0, 0, HEX_RADIUS * 0.96);
    const innerCorners = getHexCorners(0, 0, HEX_RADIUS * 0.87);

    const shape = new THREE.Shape();
    outerCorners.forEach((c, i) => {
      if (i === 0) shape.moveTo(c.x, -c.z);
      else shape.lineTo(c.x, -c.z);
    });
    shape.closePath();

    const hole = new THREE.Path();
    innerCorners.forEach((c, i) => {
      if (i === 0) hole.moveTo(c.x, -c.z);
      else hole.lineTo(c.x, -c.z);
    });
    hole.closePath();
    shape.holes.push(hole);

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    return new THREE.Mesh(geo, materials.villagerSelectHex);
  }

  function createVillager3D(id) {
    const root = new THREE.Group();
    root.name = `Villager_${id}`;
    root.userData.villagerId = id;

    const selectHex = createHexSelectOutlineMesh();
    selectHex.position.y = 0.03;
    selectHex.visible = false;
    root.add(selectHex);

    const shadow = new THREE.Mesh(sharedGeos.villagerShadow, materials.villagerShadow);
    shadow.position.set(0.08, 0.015, 0.08);
    root.add(shadow);

    const baseGroup = new THREE.Group();
    root.add(baseGroup);

    const baseSide = new THREE.Mesh(sharedGeos.villagerBaseSide, materials.villagerBaseSide);
    baseSide.position.y = 0.06;
    baseSide.castShadow = true;
    baseSide.receiveShadow = true;
    baseGroup.add(baseSide);

    const baseRim = new THREE.Mesh(sharedGeos.villagerBaseRim, materials.villagerBaseRim);
    baseRim.position.y = 0.115;
    baseRim.castShadow = true;
    baseGroup.add(baseRim);

    const baseTop = new THREE.Mesh(sharedGeos.villagerBaseTop, materials.villagerBaseTop);
    baseTop.position.y = 0.118;
    baseTop.receiveShadow = true;
    baseGroup.add(baseTop);

    const figurePivot = new THREE.Group();
    figurePivot.position.y = 0.13;
    root.add(figurePivot);

    const tunic = new THREE.Mesh(sharedGeos.villagerTunic, materials.villagerTunic);
    tunic.castShadow = true;
    tunic.receiveShadow = true;
    figurePivot.add(tunic);

    const belt = new THREE.Mesh(sharedGeos.villagerBelt, materials.villagerBelt);
    belt.position.y = 0.165;
    belt.castShadow = true;
    figurePivot.add(belt);

    const headGroup = new THREE.Group();
    headGroup.position.y = 0.78;
    figurePivot.add(headGroup);

    const head = new THREE.Mesh(sharedGeos.villagerHead, materials.villagerSkin);
    head.castShadow = true;
    head.receiveShadow = true;
    headGroup.add(head);

    [-1, 1].forEach((side) => {
      const eye = new THREE.Mesh(sharedGeos.sphereLow, materials.villagerEye);
      eye.scale.set(0.028, 0.032, 0.028);
      eye.position.set(0.205, 0.02, side * 0.078);
      headGroup.add(eye);
    });

    const hatGroup = new THREE.Group();
    hatGroup.position.y = 0.165;
    headGroup.add(hatGroup);

    const hatBrim = new THREE.Mesh(sharedGeos.villagerHatBrim, materials.villagerHatRim);
    hatBrim.castShadow = true;
    hatBrim.receiveShadow = true;
    hatGroup.add(hatBrim);

    const hatTop = new THREE.Mesh(sharedGeos.villagerHatTop, materials.villagerHat);
    hatTop.position.y = 0.095;
    hatTop.castShadow = true;
    hatTop.receiveShadow = true;
    hatGroup.add(hatTop);

    root.traverse((obj) => {
      obj.userData.villagerId = id;
    });

    return { root, selectHex, baseGroup, figurePivot, headGroup };
  }


  function createSheep3D() {
    const root = new THREE.Group();

    const shadow = new THREE.Mesh(sharedGeos.shadowCircle, materials.sheepShadow);
    shadow.scale.set(0.32, 1, 0.24);
    shadow.position.set(0.02, 0.014, 0.02);
    root.add(shadow);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.y = 0.24;
    root.add(bodyPivot);

    const woolPuffs = [
      { x: 0.0,   y: 0.02, z: 0.0,   sx: 0.23, sy: 0.18, sz: 0.17, cream: false },
      { x: 0.11,  y: 0.04, z: 0.04,  sx: 0.16, sy: 0.15, sz: 0.15, cream: false },
      { x: 0.10,  y: 0.03, z: -0.05, sx: 0.15, sy: 0.15, sz: 0.14, cream: true  },
      { x: -0.12, y: 0.03, z: 0.04,  sx: 0.16, sy: 0.15, sz: 0.14, cream: true  },
      { x: -0.11, y: 0.04, z: -0.05, sx: 0.15, sy: 0.14, sz: 0.14, cream: false },
      { x: 0.0,   y: 0.12, z: 0.0,   sx: 0.17, sy: 0.13, sz: 0.15, cream: false }
    ];
    woolPuffs.forEach((p) => {
      const puff = new THREE.Mesh(sharedGeos.sphereHigh, p.cream ? materials.woolCream : materials.wool);
      puff.position.set(p.x, p.y, p.z);
      puff.scale.set(p.sx, p.sy, p.sz);
      puff.castShadow = true;
      puff.receiveShadow = true;
      bodyPivot.add(puff);
    });

    const tail = new THREE.Mesh(sharedGeos.sphereLow, materials.wool);
    tail.scale.set(0.06, 0.06, 0.06);
    tail.position.set(-0.25, 0.03, 0);
    bodyPivot.add(tail);

    const headGroup = new THREE.Group();
    headGroup.position.set(0.24, 0.04, 0);
    bodyPivot.add(headGroup);

    const head = new THREE.Mesh(sharedGeos.sphereHigh, materials.sheepFace);
    head.scale.set(0.115, 0.095, 0.09);
    head.position.set(0.05, 0, 0);
    head.castShadow = true;
    headGroup.add(head);

    const tuft = new THREE.Mesh(sharedGeos.sphereLow, materials.wool);
    tuft.scale.set(0.065, 0.055, 0.065);
    tuft.position.set(0.01, 0.085, 0);
    headGroup.add(tuft);

    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(sharedGeos.sphereLow, materials.sheepFace);
      ear.scale.set(0.042, 0.024, 0.065);
      ear.position.set(0.02, 0.03, side * 0.095);
      ear.rotation.x = side * 0.35;
      headGroup.add(ear);
    });

    const eyes = [];
    [-1, 1].forEach((side) => {
      const wEye = new THREE.Mesh(sharedGeos.sphereLow, materials.eyeWhite);
      wEye.scale.set(0.022, 0.026, 0.022);
      wEye.position.set(0.132, 0.022, side * 0.042);
      headGroup.add(wEye);
      eyes.push(wEye);

      const pupil = new THREE.Mesh(sharedGeos.sphereLow, materials.eyePupil);
      pupil.scale.set(0.014, 0.016, 0.014);
      pupil.position.set(0.148, 0.022, side * 0.046);
      headGroup.add(pupil);
      eyes.push(pupil);
    });

    const legs = [];
    [
      [0.12, -0.10, 0.075],
      [0.12, -0.10, -0.075],
      [-0.12, -0.10, 0.075],
      [-0.12, -0.10, -0.075]
    ].forEach(([lx, ly, lz]) => {
      const legPivot = new THREE.Group();
      legPivot.position.set(lx, ly, lz);
      const legMesh = new THREE.Mesh(sharedGeos.cylinder, materials.sheepLeg);
      legMesh.scale.set(0.026, 0.16, 0.026);
      legMesh.position.y = -0.07;
      legMesh.castShadow = true;
      legPivot.add(legMesh);
      bodyPivot.add(legPivot);
      legs.push(legPivot);
    });

    return { root, bodyPivot, headGroup, legs, eyes };
  }


  function spawnWorldDust(wx, wy, wz, colorHex, count = 4, size = 0.045, speed = 0.75) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85 });
      const m = new THREE.Mesh(sharedGeos.sphereLow, mat);
      m.scale.setScalar(size * (0.75 + Math.random() * 0.5));
      m.position.set(wx, wy, wz);
      particleGroup.add(m);

      particles.push({
        mesh: m,
        vx: Math.cos(ang) * speed * (0.4 + Math.random() * 0.7),
        vy: 0.55 + Math.random() * 0.85,
        vz: Math.sin(ang) * speed * (0.4 + Math.random() * 0.7),
        life: 0.36 + Math.random() * 0.28,
        maxLife: 0.64
      });
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particleGroup.remove(p.mesh);
        p.mesh.material.dispose();
        particles.splice(i, 1);
        continue;
      }
      p.vy -= 5.8 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
      p.mesh.scale.multiplyScalar(1 - dt * 1.4);
    }
  }

  function updateForestWind(elapsed) {
    for (let i = 0; i < treeList.length; i++) {
      const t = treeList[i];
      t.crownPivot.rotation.z = Math.sin(elapsed * t.speed + t.phase) * t.amp;
      t.crownPivot.rotation.x = Math.cos(elapsed * t.speed * 0.8 + t.phase) * t.amp * 0.7;
    }
  }

  function updateWheatWind(elapsed) {
    if (!wheatStemInstanced || !wheatHeadInstanced || wheatStalkData.length === 0) return;
    for (let i = 0; i < wheatStalkData.length; i++) {
      const st = wheatStalkData[i];
      const swayX = Math.sin(elapsed * 2.2 + st.phase) * 0.12;
      const swayZ = Math.cos(elapsed * 1.8 + st.phase * 0.8) * 0.08;

      tempDummy.position.set(st.x, st.y, st.z);
      tempDummy.rotation.set(swayZ, st.rotY, swayX);
      tempDummy.scale.setScalar(st.scale);
      tempDummy.updateMatrix();

      wheatStemInstanced.setMatrixAt(i, tempDummy.matrix);
      wheatHeadInstanced.setMatrixAt(i, tempDummy.matrix);
    }
    wheatStemInstanced.instanceMatrix.needsUpdate = true;
    wheatHeadInstanced.instanceMatrix.needsUpdate = true;
  }

  function updateMineLanterns(elapsed) {
    for (let i = 0; i < mineLanterns.length; i++) {
      const l = mineLanterns[i];
      const flicker = 0.90 + Math.sin(elapsed * 9.5 + l.phase) * 0.09 + Math.cos(elapsed * 17.3 + l.phase) * 0.05;
      l.glass.scale.setScalar(flicker);
      l.halo.material.opacity = 0.20 + flicker * 0.12;
      l.halo.scale.setScalar(0.92 + flicker * 0.14);
      l.pivot.rotation.z = Math.sin(elapsed * 2.1 + l.phase) * 0.09;
      l.pivot.rotation.x = Math.cos(elapsed * 1.6 + l.phase) * 0.04;
    }
  }

  function updateMineAnimations(dt, elapsed) {
    const WHEEL_RADIUS = 0.068;
    const TUNNEL_Z = -0.34;
    const STOP_Z = 0.50;

    for (let i = 0; i < mineAnimations.length; i++) {
      const anim = mineAnimations[i];
      anim.root.updateMatrixWorld(true);
      const prevZ = anim.cartZ;

      if (anim.phase === 'mining') {
        anim.cartRoot.visible = false;
        anim.bucketPivot.rotation.z = 0;
        anim.oreLoadGroup.visible = true;
        anim.oreLoadGroup.scale.set(1, 1, 1);

        if (anim.targetPileDrain) {
          anim.pileFill = Math.max(0.26, anim.pileFill - dt * 0.24);
          applyOrePileVisual(anim);
        }

        anim.dustTimer -= dt;
        if (anim.dustTimer <= 0) {
          anim.dustTimer = 0.55 + Math.random() * 0.45;
          mineTmpVec.set((Math.random() - 0.5) * 0.24, 0.22 + Math.random() * 0.12, 0.08);
          mineTmpVec.applyMatrix4(anim.root.matrixWorld);
          spawnWorldDust(mineTmpVec.x, mineTmpVec.y, mineTmpVec.z, 0xdbeafe, 2, 0.04, 0.35);
        }

        anim.timer += dt;
        if (anim.timer >= 2.75) {
          anim.phase = 'exit';
          anim.timer = 0;
          anim.targetPileDrain = false;
          anim.cartZ = TUNNEL_Z;
          anim.cartRoot.visible = true;
        }
      } else if (anim.phase === 'exit') {
        const dur = 1.85;
        anim.timer = Math.min(dur, anim.timer + dt);
        const u = anim.timer / dur;
        const ease = 1 - Math.pow(1 - u, 2.2);
        anim.cartZ = TUNNEL_Z + (STOP_Z - TUNNEL_Z) * ease;
        anim.cartRoot.visible = anim.cartZ > -0.28;
        anim.cartRoot.position.y = 0.075 + Math.abs(Math.sin(elapsed * 26 + i)) * 0.004 * (1 - u);

        if (anim.timer >= dur) {
          anim.phase = 'pause_before_dump';
          anim.timer = 0;
          anim.cartRoot.position.y = 0.075;
        }
      } else if (anim.phase === 'pause_before_dump') {
        anim.timer += dt;
        if (anim.timer >= 0.35) {
          anim.phase = 'dumping';
          anim.timer = 0;
          for (let f = 0; f < anim.fallingChunks.length; f++) {
            const fc = anim.fallingChunks[f];
            fc.active = false;
            fc.spawned = false;
            fc.t = 0;
            fc.mesh.visible = false;
          }
        }
      } else if (anim.phase === 'dumping') {
        const dur = 1.65;
        anim.timer = Math.min(dur, anim.timer + dt);
        const u = anim.timer / dur;

        const tiltEase = Math.min(1, u / 0.36);
        const smoothTilt = tiltEase * tiltEase * (3 - 2 * tiltEase);
        anim.bucketPivot.rotation.z = -0.98 * smoothTilt;

        const unloadT = Math.max(0, Math.min(1, (u - 0.16) / 0.62));
        if (unloadT >= 1) {
          anim.oreLoadGroup.visible = false;
        } else {
          anim.oreLoadGroup.visible = true;
          const sc = 1 - unloadT * 0.92;
          anim.oreLoadGroup.scale.set(1, sc, sc);
        }

        for (let f = 0; f < anim.fallingChunks.length; f++) {
          const fc = anim.fallingChunks[f];
          if (!fc.spawned && u >= fc.triggerAt) {
            fc.spawned = true;
            fc.active = true;
            fc.t = 0;
            fc.sx = 0.32 + (Math.random() - 0.5) * 0.05;
            fc.sy = 0.27;
            fc.sz = STOP_Z + (Math.random() - 0.5) * 0.24;
            fc.ex = anim.binCenterX + (Math.random() - 0.5) * 0.22;
            fc.ey = 0.12 + anim.pileFill * 0.15;
            fc.ez = anim.binCenterZ + (Math.random() - 0.5) * 0.22;
            fc.mesh.scale.setScalar(0.82 + Math.random() * 0.36);
            fc.mesh.visible = true;
          }
          if (fc.active) {
            fc.t += dt / fc.dur;
            if (fc.t >= 1) {
              fc.active = false;
              fc.mesh.visible = false;
              anim.pileFill = Math.min(1.0, anim.pileFill + 0.042);
              applyOrePileVisual(anim);

              mineTmpVec.set(fc.ex, fc.ey, fc.ez).applyMatrix4(anim.root.matrixWorld);
              spawnWorldDust(mineTmpVec.x, mineTmpVec.y, mineTmpVec.z, 0xcbd5e1, 3, 0.036, 0.65);
            } else {
              const p = fc.t;
              fc.mesh.position.set(
                fc.sx + (fc.ex - fc.sx) * p,
                fc.sy + (fc.ey - fc.sy) * p + Math.sin(p * Math.PI) * fc.arcH,
                fc.sz + (fc.ez - fc.sz) * p
              );
              fc.mesh.rotation.x += dt * 7.5;
              fc.mesh.rotation.z += dt * 5.2;
            }
          }
        }

        if (anim.timer >= dur) {
          anim.phase = 'return_upright';
          anim.timer = 0;
          for (let f = 0; f < anim.fallingChunks.length; f++) {
            anim.fallingChunks[f].mesh.visible = false;
            anim.fallingChunks[f].active = false;
          }
        }
      } else if (anim.phase === 'return_upright') {
        const dur = 0.62;
        anim.timer = Math.min(dur, anim.timer + dt);
        const u = anim.timer / dur;
        const bounce = Math.sin(u * Math.PI * 1.35) * (1 - u) * 0.08;
        anim.bucketPivot.rotation.z = -0.98 * (1 - u * u) + bounce;

        if (anim.timer >= dur) {
          anim.bucketPivot.rotation.z = 0;
          anim.phase = 'enter';
          anim.timer = 0;
        }
      } else if (anim.phase === 'enter') {
        const dur = 1.75;
        anim.timer = Math.min(dur, anim.timer + dt);
        const u = anim.timer / dur;
        const ease = u * u * (2.2 - 1.2 * u);
        anim.cartZ = STOP_Z + (TUNNEL_Z - STOP_Z) * ease;
        anim.cartRoot.visible = anim.cartZ > -0.28;
        anim.cartRoot.position.y = 0.075 + Math.abs(Math.sin(elapsed * 26 + i)) * 0.004;

        if (anim.timer >= dur) {
          anim.phase = 'mining';
          anim.timer = 0;
          anim.cartRoot.visible = false;
          anim.cartRoot.position.y = 0.075;
          anim.targetPileDrain = anim.pileFill >= 0.90;
        }
      }

      anim.cartRoot.position.z = anim.cartZ;
      const dz = anim.cartZ - prevZ;
      if (Math.abs(dz) > 0.00001) {
        const dAngle = dz / WHEEL_RADIUS;
        for (let w = 0; w < anim.wheels.length; w++) {
          anim.wheels[w].rotation.x += dAngle;
        }
      }
    }
  }

    initMaterials();
    initSharedGeometries();
    // Animierte Teile, deren Objekt nicht mehr in der Szene hängt, aussortieren
    const attached = (o) => { while (o) { if (o.isScene) return true; o = o.parent; } return false; };
    const prune = (list, get) => { for (let i = list.length - 1; i >= 0; i--) if (!attached(get(list[i]))) { const x = list[i]; list.splice(i, 1); x.halo?.material?.dispose?.(); } };
    function update(dt, elapsed) {
      prune(hutSmokeList, (x) => x.mesh); prune(hutFlags, (x) => x.mesh); prune(wallFlags, (x) => x.mesh);
      prune(mineLanterns, (x) => x.pivot); prune(mineAnimations, (x) => x.root);
      updateHutAnimations(dt, elapsed);
      updateMineLanterns(elapsed);
      updateMineAnimations(dt, elapsed);
      if (particleGroup) updateParticles(dt);
    }
    return {
      HEX_RADIUS, SQRT3, RIVER_WATER_Y, HUT_BASE_Y, WALL_BASE_Y, WALL_HALF_EDGE,
      materials, sharedGeos, seededRandom, meadowHillNoise, distToSegment,
      createTree3D, createSnowMountainGeometry, carveMountainClearance, createMainMineEntrance3D,
      createHaystack3D, createRedHut3D, buildWallArm3D, buildWallTowerOrHub3D, createVillager3D,
      createSheep3D, createHexSelectOutlineMesh, createRiverWaterShaderMaterial,
      setParticleGroup(g) { particleGroup = g; },
      animating: () => hutSmokeList.length + hutFlags.length + wallFlags.length + mineLanterns.length + mineAnimations.length + particles.length > 0,
      update,
    };
  }
  window.LucaHexModels = LucaHexModels;
})();
