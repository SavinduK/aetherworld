import * as THREE from 'three';

/**
 * First-person translucent solar-gold arcane Shield Spell visual mounted to the camera.
 * Keeps the center sightline clear while framing a glowing runic hex-barrier ahead of the hands,
 * flaring sharply on orb blocks, flashing bright white-gold on Perfect Parries, and briefly
 * shattering if struck by an unblockable crimson orb without Aegis Guard.
 */
export class ShieldSpellVisual {
  public readonly root: THREE.Group;

  private readonly hexMat: THREE.MeshBasicMaterial;
  private readonly rimMat: THREE.MeshBasicMaterial;
  private readonly runeRingMat: THREE.MeshBasicMaterial;
  private readonly runeTex: THREE.CanvasTexture;
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly outerRing: THREE.Mesh;
  private readonly innerRunePlane: THREE.Mesh;

  private blend = 0;
  private blockFlash = 0;
  private parryFlash = 0;
  private shatterTimer = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    this.root = new THREE.Group();
    this.root.name = 'WizardShieldSpell';
    this.root.position.set(0, -0.09, -0.78);
    this.root.visible = false;
    camera.add(this.root);

    this.runeTex = this.createShieldSigilTexture();

    const shieldGeo = new THREE.CircleGeometry(0.42, 6);
    shieldGeo.rotateZ(Math.PI / 6);
    this.geos.push(shieldGeo);
    this.hexMat = new THREE.MeshBasicMaterial({
      color: '#f5b82e',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shieldFace = new THREE.Mesh(shieldGeo, this.hexMat);
    shieldFace.renderOrder = 16;
    this.root.add(shieldFace);

    const ringGeo = new THREE.RingGeometry(0.39, 0.435, 6);
    ringGeo.rotateZ(Math.PI / 6);
    this.geos.push(ringGeo);
    this.rimMat = new THREE.MeshBasicMaterial({
      color: '#ffe88a',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.outerRing = new THREE.Mesh(ringGeo, this.rimMat);
    this.outerRing.position.z = 0.005;
    this.outerRing.renderOrder = 17;
    this.root.add(this.outerRing);

    const runeGeo = new THREE.PlaneGeometry(0.76, 0.76);
    this.geos.push(runeGeo);
    this.runeRingMat = new THREE.MeshBasicMaterial({
      map: this.runeTex,
      color: '#fff1a8',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.innerRunePlane = new THREE.Mesh(runeGeo, this.runeRingMat);
    this.innerRunePlane.position.z = 0.01;
    this.innerRunePlane.renderOrder = 18;
    this.root.add(this.innerRunePlane);
  }

  private createShieldSigilTexture(): THREE.CanvasTexture {
    const s = 256;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    const cx = s * 0.5;
    const cy = s * 0.5;

    ctx.clearRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(255, 240, 172, 0.95)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer arcane circle
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 102, 0, Math.PI * 2);
    ctx.stroke();

    // Inner rune ring
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(255, 214, 92, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, 82, 0, Math.PI * 2);
    ctx.stroke();

    // Central Protection shield crest
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255, 248, 200, 0.95)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 54);
    ctx.lineTo(cx + 42, cy - 34);
    ctx.lineTo(cx + 36, cy + 12);
    ctx.quadraticCurveTo(cx + 22, cy + 44, cx, cy + 58);
    ctx.quadraticCurveTo(cx - 22, cy + 44, cx - 36, cy + 12);
    ctx.lineTo(cx - 42, cy - 34);
    ctx.closePath();
    ctx.stroke();

    // 4-point star inside shield
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 26);
    ctx.lineTo(cx + 7, cy - 7);
    ctx.lineTo(cx + 26, cy);
    ctx.lineTo(cx + 7, cy + 7);
    ctx.lineTo(cx, cy + 26);
    ctx.lineTo(cx - 7, cy + 7);
    ctx.lineTo(cx - 26, cy);
    ctx.lineTo(cx - 7, cy - 7);
    ctx.closePath();
    ctx.stroke();

    // 6 cardinal ticks
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 86, cy + Math.sin(a) * 86);
      ctx.lineTo(cx + Math.cos(a) * 100, cy + Math.sin(a) * 100);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  public triggerBlockFlash(): void {
    this.blockFlash = 1.0;
  }

  public triggerParryFlash(): void {
    this.parryFlash = 1.0;
    this.blockFlash = 1.0;
  }

  public triggerShatter(): void {
    this.shatterTimer = 0.42;
  }

  public update(dt: number, elapsed: number, active: boolean, hasAegis: boolean): void {
    this.blockFlash = Math.max(0, this.blockFlash - dt * 4.5);
    this.parryFlash = Math.max(0, this.parryFlash - dt * 3.0);
    this.shatterTimer = Math.max(0, this.shatterTimer - dt);

    const targetBlend = active && this.shatterTimer <= 0 ? 1 : 0;
    this.blend = THREE.MathUtils.damp(this.blend, targetBlend, active ? 18 : 13, dt);

    if (this.blend < 0.01 && this.blockFlash < 0.01 && this.parryFlash < 0.01 && this.shatterTimer <= 0) {
      this.root.visible = false;
      return;
    }

    this.root.visible = true;
    const shatterFrac = this.shatterTimer / 0.42;
    const pulse = 0.94 + Math.sin(elapsed * 7.5) * 0.06;
    const scale = 0.72 + 0.28 * this.blend + this.parryFlash * 0.22 + shatterFrac * 0.35;
    this.root.scale.setScalar(scale);

    // Slight gentle bob while guarding
    this.root.position.y = -0.09 + Math.sin(elapsed * 3.6) * 0.008;
    this.innerRunePlane.rotation.z = elapsed * (hasAegis ? 0.55 : 0.26);
    this.outerRing.rotation.z = -elapsed * 0.14;

    if (this.shatterTimer > 0) {
      this.hexMat.color.set('#ff6b57');
      this.rimMat.color.set('#ffaa8a');
      this.runeRingMat.color.set('#ffd2c4');
      this.hexMat.opacity = 0.28 * shatterFrac;
      this.rimMat.opacity = 0.75 * shatterFrac;
      this.runeRingMat.opacity = 0.65 * shatterFrac;
    } else {
      const bright = this.parryFlash > 0.15;
      this.hexMat.color.set(bright ? '#fff7cf' : hasAegis ? '#ffd24d' : '#f5b82e');
      this.rimMat.color.set(bright ? '#ffffff' : hasAegis ? '#fff4b8' : '#ffe88a');
      this.runeRingMat.color.set(bright ? '#ffffff' : '#fff1a8');

      this.hexMat.opacity = (0.13 + this.blockFlash * 0.24 + this.parryFlash * 0.32) * this.blend * pulse;
      this.rimMat.opacity = (0.58 + this.blockFlash * 0.36) * this.blend;
      this.runeRingMat.opacity = (0.48 + this.blockFlash * 0.42 + (hasAegis ? 0.14 : 0)) * this.blend;
    }
  }

  public dispose(): void {
    this.root.parent?.remove(this.root);
    for (const g of this.geos) g.dispose();
    this.hexMat.dispose();
    this.rimMat.dispose();
    this.runeRingMat.dispose();
    this.runeTex.dispose();
  }
}
