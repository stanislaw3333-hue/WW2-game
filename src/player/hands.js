// Viewmodel hand swaps (player/update.js): a grip hand and an action hand (the fists baked on a bolt knob, clip or toggle; weapons/guns.js,
// HAND_OFFSETS keys bolt / clip / cock) travel between their two places, turning toward each other, and the one drawn swaps half way,
// so the hand seems to change its grip on the way. Each hand's anchor is its HAND_OFFSETS point (p + d), in gun space.
import * as THREE from 'three';

const ONE = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), dq = new THREE.Quaternion(), di = new THREE.Quaternion();
const P = new THREE.Vector3(), Q = new THREE.Vector3(), A = new THREE.Vector3();
const ZERO = new THREE.Vector3();

// a hand's anchor (its HAND_OFFSETS p + d) in its parent's space
export function anchor(g, out) { const e = g.userData.e; return out.set(e.p[0] + e.d[0], e.p[1] + e.d[1], e.p[2] + e.d[2]); }
// hand g with its anchor moved to `to` and turned by q about it
function place(g, q, to) { g.quaternion.copy(q); g.position.copy(to).sub(anchor(g, A).applyQuaternion(q)); }
// back at its baked place
export function restHand(g, visible = true) { g.position.set(0, 0, 0); g.quaternion.identity(); g.visible = visible; }
// hand g at its place moved by off and turned by q about its anchor
export function holdHand(g, off = ZERO, q = ONE) { place(g, q, anchor(g, P).add(off)); g.visible = true; }

// u 0..1: hand a (at its place + offA, turned by qA) travels to hand b's place (+ offB, turned by qB). a is drawn until u = 0.5, then b.
// On the way both turn part of the way toward the other's forearm, so they line up where they swap.
export function swapHands(a, b, u, offA = ZERO, offB = ZERO, qA = ONE, qB = ONE) {
  anchor(a, P).add(offA); anchor(b, Q).add(offB);
  P.lerp(Q, u);
  dq.setFromUnitVectors(a.userData.fore, b.userData.fore); di.copy(dq).invert();
  qa.slerpQuaternions(ONE, dq, u).multiply(qA);
  qb.slerpQuaternions(di, ONE, u).multiply(qB);
  place(a, qa, P); place(b, qb, P);
  a.visible = u < 0.5; b.visible = u >= 0.5;
}
