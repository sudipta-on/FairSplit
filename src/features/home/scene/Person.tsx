/**
 * Seated people for the café scene, built from primitives (no model files).
 * Stylised but human: proportioned torso and shoulders, jaw, nose, ears, eyes with whites and
 * pupils, eyebrows and lips, individual hair, clothes and accessories. Idle motion (breathing,
 * blinking, small head movements) stops when the visitor prefers reduced motion.
 */
import { useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Quaternion, Vector2, Vector3, type Group } from 'three';

export type Vec3 = [number, number, number];

export interface Look {
  skin: string;
  hair: string;
  top: string;
  trousers: string;
  shoes: string;
  hairStyle: 'long-bun' | 'short' | 'curly';
  sleeves: 'long' | 'short';
  beard?: boolean;
  glasses?: boolean;
  hood?: boolean;
  earrings?: boolean;
}

export interface PersonProps {
  position: Vec3;
  rotationY: number;
  look: Look;
  pose: 'mug' | 'table';
  /** Where the head turns to look, in the person's own space (radians: yaw, pitch). */
  gaze?: [number, number];
  still: boolean;
  /** Offsets the idle animation so people don't move in sync. */
  phase?: number;
  children?: ReactNode;
}

function Limb({ from, to, radius, color }: { from: Vec3; to: Vec3; radius: number; color: string }) {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const direction = b.clone().sub(a);
  const length = direction.length();
  const quaternion = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize());
  const middle = a.add(b).multiplyScalar(0.5);
  return (
    <mesh position={middle} quaternion={quaternion} castShadow>
      <capsuleGeometry args={[radius, Math.max(0.001, length - radius), 6, 14]} />
      <meshStandardMaterial color={color} roughness={0.85} />
    </mesh>
  );
}

export function Chair() {
  const wood = '#3d2a1f';
  return (
    <group>
      <mesh position={[0, 0.45, -0.02]} castShadow receiveShadow>
        <boxGeometry args={[0.46, 0.04, 0.44]} />
        <meshStandardMaterial color={wood} roughness={0.65} />
      </mesh>
      <mesh position={[0, 0.74, -0.24]} castShadow>
        <boxGeometry args={[0.46, 0.5, 0.035]} />
        <meshStandardMaterial color={wood} roughness={0.65} />
      </mesh>
      {(
        [
          [-0.2, -0.21],
          [0.2, -0.21],
          [-0.2, 0.18],
          [0.2, 0.18],
        ] as const
      ).map(([x, z]) => (
        <mesh key={`${String(x)}${String(z)}`} position={[x, 0.22, z]}>
          <cylinderGeometry args={[0.018, 0.016, 0.44, 8]} />
          <meshStandardMaterial color={wood} roughness={0.65} />
        </mesh>
      ))}
    </group>
  );
}

/** Torso profile (radius, height), turned on a lathe and flattened front-to-back. */
const TORSO_PROFILE = [
  [0.0, 0.5],
  [0.145, 0.5],
  [0.152, 0.58],
  [0.142, 0.68],
  [0.15, 0.8],
  [0.172, 0.9],
  [0.19, 0.96],
  [0.17, 1.0],
  [0.1, 1.035],
  [0.055, 1.05],
  [0.0, 1.05],
].map(([r, y]) => new Vector2(r, y));

const HEAD_Y = 1.19;

function Hair({ look }: { look: Look }) {
  const curls = useMemo(() => {
    const points: Vec3[] = [];
    for (let ring = 0; ring < 3; ring += 1) {
      const polar = 0.25 + ring * 0.38;
      const count = 6 + ring * 3;
      for (let i = 0; i < count; i += 1) {
        const azimuth = (i / count) * Math.PI * 2 + ring;
        if (ring === 2 && Math.cos(azimuth) > 0.55) continue; // keep the forehead clear
        points.push([
          Math.sin(polar) * Math.sin(azimuth) * 0.1,
          Math.cos(polar) * 0.11 + 0.02,
          Math.sin(polar) * Math.cos(azimuth) * 0.1 - 0.01,
        ]);
      }
    }
    return points;
  }, []);

  const material = <meshStandardMaterial color={look.hair} roughness={0.75} />;

  if (look.hairStyle === 'curly') {
    return (
      <group>
        <mesh position={[0, 0.02, -0.01]} scale={[0.96, 1.02, 1]}>
          <sphereGeometry args={[0.1, 20, 20, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
          {material}
        </mesh>
        {curls.map((point) => (
          <mesh key={point.join()} position={point}>
            <sphereGeometry args={[0.032, 10, 10]} />
            {material}
          </mesh>
        ))}
      </group>
    );
  }

  return (
    <group>
      {/* cap with a side parting */}
      <mesh position={[0, 0.018, -0.008]} scale={[1.04, 1.05, 1.06]} rotation={[-0.12, 0, 0]}>
        <sphereGeometry args={[0.1, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
        {material}
      </mesh>
      {look.hairStyle === 'long-bun' ? (
        <>
          {/* hair falling behind the shoulders, side locks and a bun */}
          <mesh position={[0, -0.07, -0.055]} scale={[1, 1, 0.75]}>
            <capsuleGeometry args={[0.088, 0.16, 8, 16]} />
            {material}
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.082, -0.04, 0.01]} scale={[0.45, 1, 0.8]}>
              <capsuleGeometry args={[0.04, 0.1, 6, 10]} />
              {material}
            </mesh>
          ))}
          <mesh position={[0, 0.085, -0.075]}>
            <sphereGeometry args={[0.045, 16, 16]} />
            {material}
          </mesh>
        </>
      ) : (
        <mesh position={[0, -0.02, -0.03]} scale={[1.03, 0.9, 0.95]}>
          <sphereGeometry args={[0.1, 20, 20, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.4]} />
          {material}
        </mesh>
      )}
    </group>
  );
}

function Head({
  look,
  still,
  phase,
  gaze,
}: {
  look: Look;
  still: boolean;
  phase: number;
  gaze: [number, number];
}) {
  const head = useRef<Group>(null);
  const eyes = useRef<Group>(null);

  useFrame(({ clock }) => {
    if (still || !head.current || !eyes.current) return;
    const t = clock.getElapsedTime() + phase;
    head.current.rotation.y = gaze[0] + Math.sin(t * 0.45) * 0.12;
    head.current.rotation.x = gaze[1] + Math.sin(t * 0.31) * 0.04;
    // Blink for ~120 ms roughly every 4 seconds.
    const cycle = (t + phase) % 4.2;
    eyes.current.scale.y = cycle < 0.12 ? 0.1 : 1;
  });

  const skinMaterial = <meshStandardMaterial color={look.skin} roughness={0.55} />;
  const lip = '#7a3d33';

  return (
    <group ref={head} position={[0, HEAD_Y, 0.005]} rotation={[gaze[1], gaze[0], 0]}>
      {/* cranium and jaw */}
      <mesh castShadow scale={[0.92, 1.08, 1]}>
        <sphereGeometry args={[0.1, 32, 32]} />
        {skinMaterial}
      </mesh>
      <mesh position={[0, -0.045, 0.012]} scale={[0.82, 0.78, 0.9]}>
        <sphereGeometry args={[0.09, 24, 24]} />
        {skinMaterial}
      </mesh>
      {/* nose and ears */}
      <mesh position={[0, -0.012, 0.094]} scale={[0.75, 1.25, 1]}>
        <sphereGeometry args={[0.016, 12, 12]} />
        {skinMaterial}
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.09, -0.002, -0.004]} scale={[0.45, 1, 0.8]}>
          <sphereGeometry args={[0.022, 12, 12]} />
          {skinMaterial}
        </mesh>
      ))}
      {look.earrings &&
        [-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.093, -0.03, 0]}>
            <sphereGeometry args={[0.007, 8, 8]} />
            <meshStandardMaterial color="#e2b54a" metalness={0.8} roughness={0.25} />
          </mesh>
        ))}
      {/* eyes */}
      <group ref={eyes} position={[0, 0.018, 0]}>
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.034, 0, 0.083]}>
            <mesh scale={[1, 0.7, 0.5]}>
              <sphereGeometry args={[0.015, 14, 14]} />
              <meshStandardMaterial color="#f3efe8" roughness={0.3} />
            </mesh>
            <mesh position={[0, 0, 0.006]}>
              <sphereGeometry args={[0.0085, 12, 12]} />
              <meshStandardMaterial color="#2a1a12" roughness={0.2} />
            </mesh>
          </group>
        ))}
      </group>
      {/* eyebrows */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.035, 0.043, 0.09]} rotation={[0, 0, side * -0.12]}>
          <boxGeometry args={[0.032, 0.006, 0.008]} />
          <meshStandardMaterial color={look.hair} roughness={0.8} />
        </mesh>
      ))}
      {/* lips */}
      <mesh position={[0, -0.052, 0.084]} scale={[1, 0.38, 0.5]}>
        <sphereGeometry args={[0.02, 14, 10]} />
        <meshStandardMaterial color={lip} roughness={0.5} />
      </mesh>
      {look.beard && (
        <mesh position={[0, -0.06, 0.018]} scale={[0.86, 0.72, 0.92]}>
          <sphereGeometry args={[0.09, 24, 24, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58]} />
          <meshStandardMaterial color={look.hair} roughness={0.95} />
        </mesh>
      )}
      {look.glasses && (
        <group position={[0, 0.018, 0.098]}>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.034, 0, 0]}>
              <torusGeometry args={[0.022, 0.0028, 8, 24]} />
              <meshStandardMaterial color="#141414" roughness={0.3} />
            </mesh>
          ))}
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.002, 0.002, 0.024, 6]} />
            <meshStandardMaterial color="#141414" />
          </mesh>
        </group>
      )}
      <Hair look={look} />
    </group>
  );
}

export function Person({
  position,
  rotationY,
  look,
  pose,
  gaze = [0, 0],
  still,
  phase = 0,
  children,
}: PersonProps) {
  const torso = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (still || !torso.current) return;
    const breath = Math.sin((clock.getElapsedTime() + phase) * 1.6) * 0.008;
    torso.current.scale.set(1 + breath * 0.6, 1 + breath, 1 + breath);
  });

  const hands: [Vec3, Vec3] =
    pose === 'mug'
      ? [
          [-0.068, 0.985, 0.3],
          [0.068, 0.985, 0.3],
        ]
      : [
          [-0.15, 0.79, 0.48],
          [0.15, 0.79, 0.48],
        ];
  const elbows: [Vec3, Vec3] =
    pose === 'mug'
      ? [
          [-0.215, 0.79, 0.12],
          [0.215, 0.79, 0.12],
        ]
      : [
          [-0.24, 0.78, 0.2],
          [0.24, 0.78, 0.2],
        ];
  const forearmColour = look.sleeves === 'short' ? look.skin : look.top;

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <Chair />
      {/* legs and shoes */}
      {[-0.095, 0.095].map((x) => (
        <group key={x}>
          <Limb from={[x, 0.52, -0.04]} to={[x, 0.52, 0.33]} radius={0.068} color={look.trousers} />
          <Limb from={[x, 0.5, 0.35]} to={[x, 0.09, 0.38]} radius={0.056} color={look.trousers} />
          <mesh position={[x, 0.035, 0.42]} scale={[0.8, 0.55, 1.5]} castShadow>
            <sphereGeometry args={[0.06, 14, 12]} />
            <meshStandardMaterial color={look.shoes} roughness={0.6} />
          </mesh>
        </group>
      ))}

      <group ref={torso}>
        <mesh scale={[1, 1, 0.66]} position={[0, 0, -0.02]} castShadow>
          <latheGeometry args={[TORSO_PROFILE, 32]} />
          <meshStandardMaterial color={look.top} roughness={0.92} />
        </mesh>
        {/* shoulders */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.175, 0.965, -0.02]} castShadow>
            <sphereGeometry args={[0.058, 16, 16]} />
            <meshStandardMaterial color={look.top} roughness={0.92} />
          </mesh>
        ))}
        {/* collar or hood */}
        {look.hood ? (
          <mesh position={[0, 1.03, -0.07]} rotation={[1.25, 0, 0]}>
            <torusGeometry args={[0.085, 0.035, 10, 24, Math.PI * 1.3]} />
            <meshStandardMaterial color={look.top} roughness={0.95} />
          </mesh>
        ) : (
          <mesh position={[0, 1.04, -0.015]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.052, 0.01, 8, 24]} />
            <meshStandardMaterial color={look.top} roughness={0.92} />
          </mesh>
        )}
        {/* neck */}
        <mesh position={[0, 1.075, -0.005]}>
          <cylinderGeometry args={[0.04, 0.046, 0.08, 16]} />
          <meshStandardMaterial color={look.skin} roughness={0.55} />
        </mesh>
        <Head look={look} still={still} phase={phase} gaze={gaze} />

        {/* arms: upper arm in the top's colour, forearm bare for short sleeves */}
        {[0, 1].map((index) => {
          const side = index === 0 ? -1 : 1;
          const elbow = elbows[index] ?? elbows[0];
          const hand = hands[index] ?? hands[0];
          return (
            <group key={side}>
              <Limb from={[side * 0.19, 0.95, -0.02]} to={elbow} radius={0.047} color={look.top} />
              <Limb from={elbow} to={hand} radius={0.037} color={forearmColour} />
              <mesh position={hand} scale={[0.75, 0.55, 1.15]} castShadow>
                <sphereGeometry args={[0.042, 14, 12]} />
                <meshStandardMaterial color={look.skin} roughness={0.55} />
              </mesh>
            </group>
          );
        })}
      </group>
      {children}
    </group>
  );
}
