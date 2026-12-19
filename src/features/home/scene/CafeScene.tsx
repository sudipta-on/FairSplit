/**
 * The landing page's scroll-driven café scene.
 * Ananya (the payer) sits behind a café table with a coffee and the bill. Scrolling moves the camera
 * in to the bill, splits it into each person's share, sends the payments back over UPI, and ends
 * with everyone settled. The light theme is the same café in daylight; the dark theme is at night.
 *
 * Everything is built from primitives (no model files), and the camera reads scroll progress
 * from a ref, so React never re-renders while scrolling.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import {
  AdditiveBlending,
  Euler,
  MathUtils,
  Quaternion,
  Vector3,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import { friends, payerId, shareOf } from '../story';
import { Person, type Look } from './Person';
import {
  CARD_ASPECT,
  receiptTexture,
  settledBadgeTexture,
  shareCardTexture,
  windowTexture,
} from './textures';

type Vec3 = [number, number, number];

export type SceneTheme = 'light' | 'dark';

/** The café by day (light theme) and by night (dark theme). */
const PALETTES = {
  dark: {
    clear: '#0b1d1f',
    sky: '#6fb7bd',
    ground: '#0b1d1f',
    hemisphere: 0.55,
    floor: '#13292b',
    wall: '#173638',
    frame: '#0c1c1e',
    lamp: 14,
    fill: '#79d6db',
    fillIntensity: 2.5,
    sun: 0,
  },
  light: {
    clear: '#eaf1ee',
    sky: '#ffffff',
    ground: '#cdbfa9',
    hemisphere: 1.5,
    floor: '#cbb596',
    wall: '#e4ece7',
    frame: '#6d7c77',
    lamp: 6,
    fill: '#ffffff',
    fillIntensity: 2,
    sun: 1.6,
  },
} as const;

type Palette = (typeof PALETTES)[SceneTheme];

// ---------------------------------------------------------------------------------------------
// Timeline helpers. Progress runs 0 → 1 across the five story sections; each section is fully
// in view at 0, 0.25, 0.5, 0.75 and 1.
// ---------------------------------------------------------------------------------------------

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const span = (p: number, from: number, to: number) => clamp01((p - from) / (to - from));
const smooth = (t: number) => t * t * (3 - 2 * t);

interface CameraKey {
  at: number;
  position: Vec3;
  target: Vec3;
}

const CAMERA_KEYS: CameraKey[] = [
  { at: 0, position: [0.2, 2.35, 5.4], target: [0, 0.95, -0.2] }, // the table, wide
  { at: 0.25, position: [0.05, 1.5, 1.2], target: [0.06, 0.74, 0.3] }, // over the bill
  { at: 0.5, position: [0, 1.5, 2.05], target: [0, 1.25, 0.25] }, // the four shares
  { at: 0.75, position: [2.0, 2.0, 2.5], target: [0.45, 0.98, -0.45] }, // payments to the payer
  { at: 1, position: [-0.3, 2.8, 5.5], target: [0, 1.0, -0.3] }, // everyone settled
];

function cameraAt(p: number, position: Vector3, target: Vector3) {
  let index = 0;
  while (index < CAMERA_KEYS.length - 2 && p > (CAMERA_KEYS[index + 1]?.at ?? 1)) index += 1;
  const a = CAMERA_KEYS[index];
  const b = CAMERA_KEYS[index + 1];
  if (!a || !b) return;
  const t = smooth(span(p, a.at, b.at));
  position.set(...a.position).lerp(new Vector3(...b.position), t);
  target.set(...a.target).lerp(new Vector3(...b.target), t);
}

// ---------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------

const TABLE_TOP = 0.75;
const SEAT_DISTANCE = 1.02;
const RECEIPT_POSITION: Vec3 = [0.06, TABLE_TOP + 0.006, 0.32];
const RECEIPT_SIZE: [number, number] = [0.34, 0.34 / 0.58];

/** Seats around the round table, by angle from the camera axis. The fourth person (you) is the viewer. */
const seats: Record<string, { angle: number } | undefined> = {
  payer: { angle: Math.PI },
  coffee: { angle: -Math.PI * 0.56 },
  flatmate: { angle: Math.PI * 0.56 },
};

function seatPosition(angle: number, distance = SEAT_DISTANCE): Vec3 {
  return [Math.sin(angle) * distance, 0, Math.cos(angle) * distance];
}

/** Where your payment starts: just in front of the camera's side of the table. */
const VIEWER_POSITION: Vec3 = [0.1, 0.95, 1.25];
const MUG_WORLD: Vec3 = [0, 1.0, -SEAT_DISTANCE + 0.3];

/** How each person looks. Colours of the tops match their split cards. */
const looks: Record<string, Look> = {
  payer: {
    skin: '#b27a55',
    hair: '#1a110d',
    top: '#1aa3ad',
    trousers: '#2b3440',
    shoes: '#e8e4dc',
    hairStyle: 'long-bun',
    sleeves: 'long',
    earrings: true,
  },
  coffee: {
    skin: '#8f5b3c',
    hair: '#16100c',
    top: '#d79a2b',
    trousers: '#3a4048',
    shoes: '#24201c',
    hairStyle: 'short',
    sleeves: 'long',
    beard: true,
    hood: true,
  },
  flatmate: {
    skin: '#a56d4a',
    hair: '#120c09',
    top: '#c9544b',
    trousers: '#27303c',
    shoes: '#f1efe9',
    hairStyle: 'curly',
    sleeves: 'short',
    glasses: true,
  },
};

/** Where each person looks: one at their phone, one across at the payer, the payer at the bill. */
const gazes: Record<string, [number, number]> = {
  payer: [0, 0.22],
  coffee: [0.15, 0.38],
  flatmate: [0.35, 0.05],
};

// ---------------------------------------------------------------------------------------------
// Scene pieces
// ---------------------------------------------------------------------------------------------

/** The payer's mug, with steam that drifts up unless reduced motion is on. */
function Mug({ still }: { still: boolean }) {
  const steam = useRef<(Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    if (still) return;
    const time = clock.getElapsedTime();
    steam.current.forEach((puff, index) => {
      if (!puff) return;
      const t = (time * 0.35 + index / 4) % 1;
      puff.position.set(Math.sin(time * 1.3 + index) * 0.025, 0.09 + t * 0.26, -0.01);
      puff.scale.setScalar(0.012 + t * 0.03);
      (puff.material as MeshBasicMaterial).opacity = 0.07 * Math.sin(t * Math.PI);
    });
  });
  return (
    <group position={[0, 0.995, 0.3]}>
      <mesh castShadow>
        <cylinderGeometry args={[0.055, 0.047, 0.12, 24, 1, true]} />
        <meshStandardMaterial color="#f2f5f4" roughness={0.35} side={2} />
      </mesh>
      <mesh position={[0, -0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.047, 24]} />
        <meshStandardMaterial color="#f2f5f4" />
      </mesh>
      <mesh position={[0, 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.052, 24]} />
        <meshStandardMaterial color="#4a2a17" roughness={0.3} />
      </mesh>
      <mesh position={[0.07, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <torusGeometry args={[0.03, 0.009, 8, 16, Math.PI]} />
        <meshStandardMaterial color="#f2f5f4" roughness={0.35} />
      </mesh>
      {!still &&
        [0, 1, 2, 3].map((index) => (
          <mesh
            key={index}
            ref={(mesh) => {
              steam.current[index] = mesh;
            }}
          >
            <sphereGeometry args={[1, 12, 12]} />
            <meshBasicMaterial
              color="#e8f4f2"
              transparent
              opacity={0}
              depthWrite={false}
              blending={AdditiveBlending}
            />
          </mesh>
        ))}
    </group>
  );
}

function Table() {
  return (
    <group>
      <mesh position={[0, TABLE_TOP - 0.02, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.78, 0.78, 0.04, 64]} />
        <meshStandardMaterial color="#6b4630" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.37, 0]} castShadow>
        <cylinderGeometry args={[0.05, 0.06, 0.7, 16]} />
        <meshStandardMaterial color="#1f2a2c" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0.02, 0]} receiveShadow>
        <cylinderGeometry args={[0.32, 0.34, 0.03, 32]} />
        <meshStandardMaterial color="#1f2a2c" roughness={0.5} metalness={0.4} />
      </mesh>
    </group>
  );
}

function Room({ windowMap, palette }: { windowMap: Texture; palette: Palette }) {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <meshStandardMaterial color={palette.floor} roughness={0.95} />
      </mesh>
      <mesh position={[0, 3, -2.8]}>
        <planeGeometry args={[30, 6]} />
        <meshStandardMaterial color={palette.wall} roughness={1} />
      </mesh>
      {/* Window onto the city, by day or by night. */}
      <group position={[-1.6, 1.75, -2.78]}>
        <mesh position={[0, 0, -0.005]}>
          <planeGeometry args={[1.72, 1.12]} />
          <meshStandardMaterial color={palette.frame} roughness={0.6} />
        </mesh>
        <mesh>
          <planeGeometry args={[1.6, 1.0]} />
          <meshBasicMaterial map={windowMap} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.01]}>
          <boxGeometry args={[0.04, 1.0, 0.02]} />
          <meshStandardMaterial color={palette.frame} />
        </mesh>
      </group>
      {/* A shelf with jars, for scale and warmth. */}
      <group position={[1.6, 1.5, -2.7]}>
        <mesh castShadow>
          <boxGeometry args={[1.3, 0.04, 0.22]} />
          <meshStandardMaterial color="#4a3020" roughness={0.7} />
        </mesh>
        {[-0.45, -0.18, 0.1, 0.38].map((x, index) => (
          <mesh key={x} position={[x, 0.13, 0]}>
            <cylinderGeometry args={[0.07, 0.07, 0.22 - index * 0.02, 16]} />
            <meshStandardMaterial
              color={['#d79a2b', '#2b7b6f', '#b9472f', '#e0c08f'][index] ?? '#d79a2b'}
              roughness={0.4}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function Lamp() {
  return (
    <group position={[0, 2.25, 0]}>
      <mesh position={[0, 0.6, 0]}>
        <cylinderGeometry args={[0.006, 0.006, 1.2, 6]} />
        <meshBasicMaterial color="#0a1414" />
      </mesh>
      <mesh>
        <coneGeometry args={[0.26, 0.22, 32, 1, true]} />
        <meshStandardMaterial
          color="#e09a2a"
          emissive="#8a4f0c"
          emissiveIntensity={0.8}
          roughness={0.5}
          side={2}
        />
      </mesh>
      <mesh position={[0, -0.08, 0]}>
        <sphereGeometry args={[0.06, 16, 16]} />
        <meshBasicMaterial color="#fff1cf" toneMapped={false} />
      </mesh>
    </group>
  );
}

function Phone({ position, rotation, glow }: { position: Vec3; rotation: number; glow: RefObject<number> }) {
  const screen = useRef<MeshStandardMaterial>(null);
  useFrame(() => {
    if (screen.current) screen.current.emissiveIntensity = 0.05 + glow.current * 2.2;
  });
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <RoundedBox args={[0.085, 0.012, 0.17]} radius={0.006} smoothness={3} castShadow>
        <meshStandardMaterial color="#111b1d" roughness={0.4} metalness={0.3} />
      </RoundedBox>
      <mesh position={[0, 0.0065, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.074, 0.155]} />
        <meshStandardMaterial ref={screen} color="#0d2224" emissive="#3fc1c9" emissiveIntensity={0.05} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// The animated story layer
// ---------------------------------------------------------------------------------------------

interface StoryProps {
  progress: RefObject<number>;
  reducedMotion: boolean;
  textures: SceneTextures;
}

function Story({ progress, reducedMotion, textures }: StoryProps) {
  const eased = useRef(progress.current);
  const lookTarget = useRef(new Vector3());
  const desiredPosition = useRef(new Vector3());
  const desiredTarget = useRef(new Vector3());
  const receipt = useRef<Mesh>(null);
  const cards = useRef<(Mesh | null)[]>([]);
  const coins = useRef<(Mesh | null)[]>([]);
  const badges = useRef<(Mesh | null)[]>([]);
  const phoneGlow = useRef(0);
  const flatQuaternion = useMemo(() => new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0.12)), []);
  const scratch = useMemo(() => ({ v: new Vector3(), q: new Quaternion() }), []);

  const coinPaths = useMemo(() => {
    const from = (id: string): Vec3 => {
      const seat = seats[id];
      if (!seat) return VIEWER_POSITION;
      const [x, , z] = seatPosition(seat.angle, 0.55);
      return [x, TABLE_TOP + 0.02, z];
    };
    return friends.filter((f) => f.id !== payerId).map((f) => ({ id: f.id, from: from(f.id) }));
  }, []);

  // Camera and viewport come from the frame state: R3F expects them to be mutated each frame.
  useFrame(({ camera, size }, delta) => {
    const target = progress.current;
    eased.current = reducedMotion ? target : MathUtils.damp(eased.current, target, 5, Math.min(delta, 0.1));
    const p = eased.current;

    // Camera: narrower screens step back so the scene still fits, and aim a little lower so the
    // subject sits above the text at the bottom of the screen.
    const aspect = size.width / size.height;
    const narrow = aspect < 1;
    cameraAt(p, desiredPosition.current, desiredTarget.current);
    if (narrow) {
      const pull = MathUtils.clamp(0.85 / aspect, 1.15, 1.75);
      desiredPosition.current.sub(desiredTarget.current).multiplyScalar(pull).add(desiredTarget.current);
      desiredTarget.current.y -= 0.34;
    }
    camera.position.copy(desiredPosition.current);
    lookTarget.current.copy(desiredTarget.current);
    camera.lookAt(lookTarget.current);
    const perspective = camera as PerspectiveCamera;
    // On wide screens the copy sits on the left: shift the subject into the open space on the right.
    const offset = narrow ? 0 : -7;
    if (perspective.filmOffset !== offset) {
      perspective.filmOffset = offset;
      perspective.updateProjectionMatrix();
    }

    // The bill: lies on the table, then lifts and fades as it becomes four shares.
    const split = smooth(span(p, 0.3, 0.46));
    if (receipt.current) {
      receipt.current.visible = split < 1;
      (receipt.current.material as MeshStandardMaterial).opacity = 1 - split;
      receipt.current.position.set(
        RECEIPT_POSITION[0],
        RECEIPT_POSITION[1] + split * 0.25,
        RECEIPT_POSITION[2],
      );
    }

    // Share cards: rise from the bill into a fan (a 2 × 2 grid on narrow screens), then go
    // back down as the payments start.
    const rise = smooth(span(p, 0.32, 0.5));
    const leave = smooth(span(p, 0.55, 0.66));
    cards.current.forEach((card, index) => {
      if (!card) return;
      // A 2 × 2 grid beside the copy (above it on phones).
      const width = narrow ? 0.38 : 0.3;
      const column = index % 2 === 0 ? -1 : 1;
      const row = index < 2 ? 1 : -1;
      const fan: Vec3 = [
        column * (width / 2 + 0.012) + (narrow ? 0 : 0),
        (narrow ? 1.34 : 1.31) + row * (width / CARD_ASPECT / 2 + 0.012),
        0.3,
      ];
      scratch.v.set(...RECEIPT_POSITION).lerp(new Vector3(...fan), rise);
      scratch.v.y -= leave * 0.35;
      card.position.copy(scratch.v);
      scratch.q.copy(flatQuaternion).slerp(camera.quaternion, rise);
      card.quaternion.copy(scratch.q);
      const scale = width * (0.25 + 0.75 * rise) * (1 - leave * 0.5);
      card.scale.setScalar(scale);
      card.visible = rise > 0.01 && leave < 0.99;
      (card.material as MeshBasicMaterial).opacity = Math.min(1, rise * 2) * Math.max(0, 1 - leave * 1.6);
    });

    // UPI: phones light up, then each person's payment arcs over to the payer.
    phoneGlow.current = span(p, 0.52, 0.6) * (1 - span(p, 0.8, 0.88));
    coins.current.forEach((coin, index) => {
      const path = coinPaths[index];
      if (!coin || !path) return;
      const start = 0.6 + index * 0.035;
      const t = smooth(span(p, start, start + 0.12));
      coin.visible = t > 0 && t < 1;
      scratch.v.set(...path.from).lerp(new Vector3(...MUG_WORLD), t);
      scratch.v.y += Math.sin(t * Math.PI) * 0.45;
      coin.position.copy(scratch.v);
      coin.rotation.set(Math.PI / 2, 0, t * Math.PI * 4);
    });

    // Settled: a green tick over each head.
    const settled = smooth(span(p, 0.84, 0.94));
    badges.current.forEach((badge, index) => {
      if (!badge) return;
      badge.visible = settled > 0.01;
      badge.quaternion.copy(camera.quaternion);
      badge.scale.setScalar(0.11 * (0.6 + 0.4 * settled));
      const bob = reducedMotion ? 0 : Math.sin(performance.now() / 600 + index) * 0.012;
      badge.position.y = 1.58 + bob;
      (badge.material as MeshBasicMaterial).opacity = settled;
    });
  });

  return (
    <group>
      <mesh ref={receipt} position={RECEIPT_POSITION} quaternion={flatQuaternion} receiveShadow>
        <planeGeometry args={RECEIPT_SIZE} />
        <meshStandardMaterial map={textures.receipt} roughness={0.9} transparent />
      </mesh>

      {friends.map((friend, index) => (
        <mesh
          key={friend.id}
          ref={(mesh) => {
            cards.current[index] = mesh;
          }}
          visible={false}
        >
          <planeGeometry args={[1, 1 / CARD_ASPECT]} />
          <meshBasicMaterial
            map={textures.cards[index] ?? null}
            transparent
            opacity={0}
            toneMapped={false}
            depthWrite={false}
          />
        </mesh>
      ))}

      {coinPaths.map((path, index) => (
        <mesh
          key={path.id}
          ref={(mesh) => {
            coins.current[index] = mesh;
          }}
          visible={false}
        >
          <cylinderGeometry args={[0.045, 0.045, 0.012, 24]} />
          <meshStandardMaterial
            color="#f5b53d"
            emissive="#f2a516"
            emissiveIntensity={0.6}
            metalness={0.6}
            roughness={0.3}
          />
        </mesh>
      ))}

      {Object.entries(seats).map(([id, seat], index) => {
        if (!seat) return null;
        const [x, , z] = seatPosition(seat.angle);
        return (
          <mesh
            key={id}
            position={[x, 1.58, z]}
            ref={(mesh) => {
              badges.current[index] = mesh;
            }}
            visible={false}
          >
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial
              map={textures.badge}
              transparent
              opacity={0}
              toneMapped={false}
              depthWrite={false}
            />
          </mesh>
        );
      })}

      {Object.entries(seats).map(([id, seat]) => {
        if (!seat || id === payerId) return null;
        const [x, , z] = seatPosition(seat.angle, 0.55);
        return (
          <Phone key={id} position={[x, TABLE_TOP + 0.006, z]} rotation={seat.angle + 0.3} glow={phoneGlow} />
        );
      })}
    </group>
  );
}

// ---------------------------------------------------------------------------------------------

interface SceneTextures {
  receipt: Texture;
  cards: Texture[];
  badge: Texture;
  window: Texture;
}

function useSceneTextures(theme: SceneTheme): SceneTextures | null {
  const [textures, setTextures] = useState<SceneTextures | null>(null);
  useEffect(() => {
    let cancelled = false;
    let made: SceneTextures | null = null;
    // Wait for the page fonts so the canvas text is drawn in them.
    void document.fonts.ready.then(() => {
      if (cancelled) return;
      made = {
        receipt: receiptTexture(theme === 'light'),
        cards: friends.map((friend) =>
          shareCardTexture(
            friend,
            shareOf(friend.id),
            friend.id === payerId ? 'Paid the bill. Own share:' : friend.note,
          ),
        ),
        badge: settledBadgeTexture(),
        window: windowTexture(theme === 'light'),
      };
      setTextures(made);
    });
    return () => {
      cancelled = true;
      if (made) {
        made.receipt.dispose();
        made.badge.dispose();
        made.window.dispose();
        made.cards.forEach((texture) => {
          texture.dispose();
        });
      }
    };
  }, [theme]);
  return textures;
}

export interface CafeSceneProps {
  progress: RefObject<number>;
  reducedMotion: boolean;
  theme?: SceneTheme;
  onReady?: () => void;
}

export default function CafeScene({ progress, reducedMotion, theme = 'dark', onReady }: CafeSceneProps) {
  const textures = useSceneTextures(theme);
  const palette = PALETTES[theme];
  const shadows = typeof window !== 'undefined' && window.innerWidth >= 768;

  return (
    <Canvas
      shadows={shadows}
      dpr={[1, 1.75]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ fov: 38, near: 0.05, far: 40, position: CAMERA_KEYS[0]?.position ?? [0, 2, 5] }}
      onCreated={() => {
        onReady?.();
      }}
      aria-hidden="true"
    >
      <color attach="background" args={[palette.clear]} />
      <fog key={theme} attach="fog" args={[palette.clear, 6, 13]} />
      <hemisphereLight key={`sky-${theme}`} args={[palette.sky, palette.ground, palette.hemisphere]} />
      {palette.sun > 0 && (
        <directionalLight position={[-2.5, 3.5, -1.5]} intensity={palette.sun} color="#fff6e5" />
      )}
      <spotLight
        position={[0, 2.2, 0]}
        angle={1.05}
        penumbra={0.75}
        intensity={palette.lamp}
        distance={7}
        decay={1.6}
        color="#ffc56b"
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
      />
      <pointLight
        position={[2.5, 2.2, 2.5]}
        intensity={palette.fillIntensity}
        color={palette.fill}
        distance={8}
      />
      <Lamp />
      <Table />
      {textures && <Room windowMap={textures.window} palette={palette} />}
      {friends.map((friend, index) => {
        const seat = seats[friend.id];
        const look = looks[friend.id];
        if (!seat || !look) return null;
        const position = seatPosition(seat.angle);
        return (
          <Person
            key={friend.id}
            position={position}
            rotationY={Math.atan2(-position[0], -position[2])}
            look={look}
            pose={friend.id === payerId ? 'mug' : 'table'}
            gaze={gazes[friend.id] ?? [0, 0]}
            still={reducedMotion}
            phase={index * 1.7}
          >
            {friend.id === payerId && <Mug still={reducedMotion} />}
          </Person>
        );
      })}
      {textures && <Story progress={progress} reducedMotion={reducedMotion} textures={textures} />}
    </Canvas>
  );
}
