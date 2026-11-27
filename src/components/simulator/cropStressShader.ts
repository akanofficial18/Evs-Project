import * as THREE from 'three';

export type BotanicalPartKind = 'stem' | 'leaf' | 'fruit';

export interface CropStressUniforms {
  uTime: { value: number };
  uDrought: { value: number };
  uNutrient: { value: number };
  uHeat: { value: number };
  uCold: { value: number };
  uWaterlog: { value: number };
  uWetness: { value: number };
  uVigor: { value: number };
  uWindAmp: { value: number };
  uMaxHeight: { value: number };
  uRipen: { value: number };
  uPartKind: { value: number };
  uIsTree: { value: number };
}

export function createCropStressUniforms(
  isTree: boolean,
  maxHeight: number,
  partKind: BotanicalPartKind
): CropStressUniforms {
  return {
    uTime: { value: 0 },
    uDrought: { value: 0 },
    uNutrient: { value: 0 },
    uHeat: { value: 0 },
    uCold: { value: 0 },
    uWaterlog: { value: 0 },
    uWetness: { value: 0 },
    uVigor: { value: 0.85 },
    uWindAmp: { value: 0.03 },
    uMaxHeight: { value: Math.max(0.4, maxHeight) },
    uRipen: { value: 0 },
    uPartKind: { value: partKind === 'stem' ? 0 : partKind === 'leaf' ? 1 : 2 },
    uIsTree: { value: isTree ? 1.0 : 0.0 },
  };
}

/**
 * Patches a MeshStandardMaterial via onBeforeCompile with GLSL vertex leaf-droop/curl/crinkle
 * and fragment chlorosis/desiccation/cold-tint/heat-scorch + procedural leaf vein & surface
 * texture/roughness shifts while keeping full PBR lighting, shadows, and InstancedMesh compatibility.
 */
export function applyBotanicalStressShader(
  material: THREE.MeshStandardMaterial,
  uniforms: CropStressUniforms,
  partKind: BotanicalPartKind
): void {
  material.customProgramCacheKey = () => `bhumi_botanical_stress_v2_${partKind}`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uDrought = uniforms.uDrought;
    shader.uniforms.uNutrient = uniforms.uNutrient;
    shader.uniforms.uHeat = uniforms.uHeat;
    shader.uniforms.uCold = uniforms.uCold;
    shader.uniforms.uWaterlog = uniforms.uWaterlog;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uVigor = uniforms.uVigor;
    shader.uniforms.uWindAmp = uniforms.uWindAmp;
    shader.uniforms.uMaxHeight = uniforms.uMaxHeight;
    shader.uniforms.uRipen = uniforms.uRipen;
    shader.uniforms.uPartKind = uniforms.uPartKind;
    shader.uniforms.uIsTree = uniforms.uIsTree;

    // 1. Vertex Shader: organic gravity droop, dry leaf-tip curl, crinkled edge warp & wind flutter
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uTime;
      uniform float uDrought;
      uniform float uHeat;
      uniform float uCold;
      uniform float uWaterlog;
      uniform float uWindAmp;
      uniform float uMaxHeight;
      uniform float uPartKind;
      uniform float uIsTree;

      varying vec3 vBotLocalPos;
      varying float vBotNormH;
      varying float vBotRadial;
      varying vec2 vBotWorldXZ;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vBotLocalPos = position;
      float botH = clamp(position.y / max(0.35, uMaxHeight), 0.0, 1.0);
      float botR = length(position.xz);
      vBotNormH = botH;
      vBotRadial = botR;

      vec2 instXZ = vec2(0.0);
      #ifdef USE_INSTANCING
        instXZ = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
      #endif
      vBotWorldXZ = instXZ;

      float plantPhase = instXZ.x * 1.73 + instXZ.y * 2.41;
      float droopStrength = clamp(uDrought * 0.85 + uHeat * 0.45 + uWaterlog * 0.55, 0.0, 1.3);

      // Keep underground tubers/roots anchored at or below y=0
      float aboveGround = step(0.01, position.y);

      if (uIsTree < 0.5) {
        // Herbaceous crops & shrubs: stems bend smoothly and leaves sag/curl visibly
        float bendFactor = botH * botH;
        float droopDirX = cos(plantPhase);
        float droopDirZ = sin(plantPhase);

        if (uPartKind > 0.5 && uPartKind < 1.5) {
          // Leaves: pronounced outer-tip gravity wilt + inward dry curl + crinkled margin wave
          float tipWeight = smoothstep(0.03, 0.36, botR);
          float leafSag = droopStrength * (0.24 * bendFactor + 0.58 * tipWeight * (0.35 + 0.65 * botH));
          transformed.y -= leafSag * aboveGround;

          // Dry/heat curl shrinks blade width & curls tips inward; cold stiffens/hunches inward
          float curl = clamp(uDrought * 0.34 + uHeat * 0.24 + uCold * 0.14, 0.0, 0.46) * tipWeight * aboveGround;
          transformed.xz *= (1.0 - curl);
          transformed.x += droopDirX * droopStrength * 0.10 * bendFactor * aboveGround;
          transformed.z += droopDirZ * droopStrength * 0.10 * bendFactor * aboveGround;

          // Dry crisp leaf-edge crinkle displacement
          float dryCrinkle = clamp(uDrought * 0.8 + uHeat * 0.6, 0.0, 1.0);
          float crinkleWave = sin(position.x * 38.0 + position.z * 42.0 + plantPhase) * 0.018 * dryCrinkle * tipWeight;
          transformed.y += crinkleWave * aboveGround;

          // Alive leaf flutter damped when severely wilted or stiffened by cold
          float flutterScale = uWindAmp * (1.0 - clamp(uDrought * 0.55 + uCold * 0.5, 0.0, 0.72));
          float flutter = sin(uTime * 2.9 + plantPhase + position.x * 4.0 + position.z * 3.5) * flutterScale * (botR + 0.25 * botH);
          transformed.y += flutter * 0.35 * aboveGround;
          transformed.x += flutter * 0.5 * aboveGround;
        } else {
          // Stems & above-ground fruits follow stalk bow
          float stemDroop = droopStrength * 0.26 * bendFactor * aboveGround;
          transformed.y -= stemDroop;
          transformed.x += droopDirX * stemDroop * 0.75;
          transformed.z += droopDirZ * stemDroop * 0.75;
        }
      } else {
        // Trees: stiff woody trunk stays upright; leaf canopy clusters droop & curl at outer crown
        if (uPartKind > 0.5 && uPartKind < 1.5) {
          float crownSpread = smoothstep(0.22, 1.3, botR);
          float canopyDroop = droopStrength * 0.42 * crownSpread * botH * aboveGround;
          transformed.y -= canopyDroop;
          float treeCurl = clamp(uDrought * 0.2 + uHeat * 0.14 + uCold * 0.08, 0.0, 0.3) * crownSpread * aboveGround;
          transformed.xz *= (1.0 - treeCurl);

          float treeFlutter = sin(uTime * 1.9 + plantPhase + position.x * 2.2) * uWindAmp * 0.45 * crownSpread * aboveGround;
          transformed.y += treeFlutter;
        }
      }`
    );

    // 2. Fragment Shader: procedural botanical surface texture, chlorosis, cold tint, desiccation & wet sheen
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uDrought;
      uniform float uNutrient;
      uniform float uHeat;
      uniform float uCold;
      uniform float uWaterlog;
      uniform float uWetness;
      uniform float uVigor;
      uniform float uRipen;
      uniform float uPartKind;
      uniform float uIsTree;

      varying vec3 vBotLocalPos;
      varying float vBotNormH;
      varying float vBotRadial;
      varying vec2 vBotWorldXZ;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      // Calibrated linear-sRGB botanical palettes
      vec3 colChlorotic = vec3(0.74, 0.66, 0.075);   // Nitrogen-deficient pale yellow
      vec3 colStrawDry  = vec3(0.50, 0.32, 0.068);   // Drought-parched olive straw
      vec3 colCrispTan  = vec3(0.26, 0.12, 0.024);   // Severe desiccated leaf tip brown
      vec3 colHeatBurn  = vec3(0.58, 0.16, 0.020);   // Upper canopy heat scorch
      vec3 colColdSlate = vec3(0.18, 0.27, 0.25);    // Cold dull bluish-green
      vec3 colColdPurp  = vec3(0.32, 0.14, 0.20);    // Cold anthocyanin margin tint
      vec3 colRipenGold = vec3(0.78, 0.52, 0.072);   // Mature golden grain/leaf senescence

      // Procedural 3D leaf venation, cellular grain & mottling texture (no UV needed)
      float veinWave = 0.5 + 0.5 * sin(vBotLocalPos.x * 46.0 + vBotLocalPos.z * 32.0) * cos(vBotLocalPos.z * 38.0 - vBotLocalPos.x * 24.0);
      float microGrain = 0.5 + 0.5 * sin(vBotLocalPos.x * 115.0 + vBotLocalPos.y * 92.0) * sin(vBotLocalPos.z * 110.0 - vBotLocalPos.y * 74.0);
      float patchNoise = 0.5 + 0.5 * sin(vBotWorldXZ.x * 1.9 + vBotLocalPos.y * 5.2) * cos(vBotWorldXZ.y * 2.3 + vBotLocalPos.x * 4.1);
      float tipMask = smoothstep(0.05, 0.52, vBotRadial * 0.78 + vBotNormH * 0.42);
      float stressSum = clamp(uDrought + uNutrient * 0.8 + uHeat + uCold * 0.8 + uWaterlog * 0.8, 0.0, 1.5);

      if (uPartKind > 0.5 && uPartKind < 1.5) {
        // LEAF MATERIAL: visible color, texture & vigor response
        // 0) Healthy soil/weather vitality boosts rich emerald contrast + clean leaf veins
        float lushBoost = clamp(uVigor * (1.0 - stressSum * 0.75), 0.0, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.84, 1.12, 0.82), lushBoost * 0.65);

        // Subtle leaf-vein & cellular texture relief (becomes rougher/speckled under stress)
        float veinContrast = mix(0.055, 0.18, clamp(stressSum, 0.0, 1.0));
        diffuseColor.rgb *= (1.0 - veinContrast * 0.5 + (veinWave * 0.6 + microGrain * 0.4) * veinContrast);

        // 1) Golden harvest ripening
        if (uRipen > 0.01) {
          float ripenMix = clamp(uRipen * (0.48 + 0.42 * vBotNormH + 0.15 * patchNoise), 0.0, 0.84);
          diffuseColor.rgb = mix(diffuseColor.rgb, colRipenGold, ripenMix);
        }

        // 2) Nutrient deficiency (interveinal chlorosis) + waterlogging lower-leaf yellowing
        float lowerYellowMask = clamp(1.18 - vBotNormH * 0.72, 0.28, 1.0);
        float chlorosisAmt = clamp(
          uNutrient * (0.64 + 0.34 * veinWave + 0.14 * patchNoise) +
          uWaterlog * 0.78 * lowerYellowMask * (0.72 + 0.28 * patchNoise),
          0.0,
          0.92
        );
        diffuseColor.rgb = mix(diffuseColor.rgb, colChlorotic, chlorosisAmt);

        // 3) Cold weather dull bluish-green + purplish margin tint
        if (uCold > 0.02) {
          float coldMix = clamp(uCold * (0.55 + 0.35 * patchNoise), 0.0, 0.78);
          diffuseColor.rgb = mix(diffuseColor.rgb, colColdSlate, coldMix);
          float purpTip = clamp((uCold - 0.25) * 1.2 * tipMask, 0.0, 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, colColdPurp, purpTip);
        }

        // 4) Drought wilting -> straw desiccation -> crisp speckled brown tips
        float dryMix = clamp(uDrought * (0.52 + 0.45 * tipMask + 0.15 * patchNoise), 0.0, 0.90);
        diffuseColor.rgb = mix(diffuseColor.rgb, colStrawDry, dryMix);

        float severeTip = clamp((uDrought - 0.30) * 1.55 * (tipMask * 0.75 + microGrain * 0.35), 0.0, 0.82);
        diffuseColor.rgb = mix(diffuseColor.rgb, colCrispTan, severeTip);

        // 5) High-temperature sun scorch on top/outer exposed foliage
        float scorchAmt = clamp(uHeat * smoothstep(0.24, 0.92, vBotNormH * 0.65 + vBotRadial * 0.55) * (0.78 + 0.22 * microGrain), 0.0, 0.82);
        diffuseColor.rgb = mix(diffuseColor.rgb, colHeatBurn, scorchAmt);

        // 6) Rain/high-humidity deepens foliage tone slightly
        diffuseColor.rgb *= mix(1.0, 0.86, uWetness * 0.55);
      } else if (uPartKind < 0.5) {
        // STEM MATERIAL: herbaceous stems yellow/dry/cold-tint visibly; tree bark stays woody
        float stemWeight = uIsTree > 0.5 ? 0.14 : 0.72;
        float stemYellow = clamp((uNutrient * 0.68 + uWaterlog * 0.58) * stemWeight, 0.0, 0.68);
        diffuseColor.rgb = mix(diffuseColor.rgb, colChlorotic * 0.85, stemYellow);
        float stemDry = clamp(uDrought * 0.82 * stemWeight, 0.0, 0.76);
        diffuseColor.rgb = mix(diffuseColor.rgb, colStrawDry, stemDry);
        if (uCold > 0.05) {
          diffuseColor.rgb = mix(diffuseColor.rgb, colColdSlate, clamp(uCold * 0.45 * stemWeight, 0.0, 0.45));
        }
      } else {
        // FRUIT / GRAIN MATERIAL: plump vibrant color when healthy, dull/shriveled/pale when stressed
        float fruitGrain = 1.0 - 0.12 * clamp(uDrought + uHeat, 0.0, 1.0) * microGrain;
        diffuseColor.rgb *= fruitGrain;
        if (uRipen > 0.01 && vBotLocalPos.y > 0.02) {
          diffuseColor.rgb = mix(diffuseColor.rgb, colRipenGold, clamp(uRipen * 0.62, 0.0, 0.72));
        }
        if (uDrought > 0.18 && vBotLocalPos.y > 0.02) {
          diffuseColor.rgb = mix(diffuseColor.rgb, colStrawDry, clamp((uDrought - 0.18) * 0.58, 0.0, 0.55));
        }
        if (uNutrient > 0.25 && vBotLocalPos.y > 0.02) {
          diffuseColor.rgb = mix(diffuseColor.rgb, colChlorotic * 0.9, clamp((uNutrient - 0.25) * 0.42, 0.0, 0.42));
        }
        if (uCold > 0.25 && vBotLocalPos.y > 0.02) {
          diffuseColor.rgb = mix(diffuseColor.rgb, colColdSlate, clamp((uCold - 0.25) * 0.45, 0.0, 0.4));
        }
      }`
    );

    // 3. Procedural Surface Texture Roughness & Micro-Normal Relief
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      float texPat = 0.5 + 0.5 * sin(vBotLocalPos.x * 95.0 + vBotLocalPos.z * 85.0) * cos(vBotLocalPos.y * 80.0 - vBotLocalPos.x * 65.0);
      if (uPartKind > 0.5 && uPartKind < 1.5) {
        // Wet leaves look waxy/glossy (0.16..0.38); healthy smooth (0.48); dry/stressed rough papery (0.85..0.98)
        float stressRough = uDrought * 0.36 + uHeat * 0.22 + uNutrient * 0.18 + uCold * 0.14;
        roughnessFactor = clamp(roughnessFactor + stressRough - uWetness * 0.36 + (texPat - 0.5) * 0.14 * clamp(uDrought + uHeat, 0.15, 1.0), 0.14, 0.98);
      } else if (uPartKind > 1.5) {
        // Fruits lose glossy sheen and turn dry/matte under drought or nutrient stress
        roughnessFactor = clamp(roughnessFactor + uDrought * 0.35 + uNutrient * 0.2 - uWetness * 0.18, 0.15, 0.96);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      if (uPartKind > 0.5 && uPartKind < 1.5) {
        float bumpScale = mix(0.03, 0.16, clamp(uDrought * 0.8 + uHeat * 0.5 + uNutrient * 0.3, 0.0, 1.0));
        float bx = cos(vBotLocalPos.x * 85.0 + vBotLocalPos.z * 60.0);
        float bz = sin(vBotLocalPos.z * 85.0 - vBotLocalPos.x * 60.0);
        normal = normalize(normal + vec3(bx, 0.0, bz) * bumpScale);
      }`
    );
  };
}
