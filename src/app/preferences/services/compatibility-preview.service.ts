// src/app/preferences/services/compatibility-preview.service.ts
// Serviço de aplicação da prévia de compatibilidade.
//
// Responsabilidade:
// - comparar dois MatchProfiles
// - gerar score agregado e razões legíveis
// - não conhece UI
// - não persiste nada

import { Injectable } from '@angular/core';
import { calculateProfileCompatibilityPreviewScore } from '../../scoring/profile/profile-compatibility-preview-score';

import { MatchProfile } from '../models/match-profile.model';
import {
  CompatibilityPreview,
  CompatibilityReason,
} from '../models/compatibility-preview.model';

@Injectable({ providedIn: 'root' })
export class CompatibilityPreviewService {
  compare(current: MatchProfile, target: MatchProfile): CompatibilityPreview {
    const {
      overallScore,
      intentScore,
      practiceScore,
      availabilityScore,
      discoveryModeScore,
      geographyScore,
      readinessScore,
    } = calculateProfileCompatibilityPreviewScore(current, target);

    const reasons: CompatibilityReason[] = [
      {
        key: 'intent_overlap',
        label: 'Cruzamento de intenção',
        matched: intentScore >= 50,
        score: intentScore,
        description:
          intentScore >= 50
            ? 'Há alinhamento razoável entre as intenções relacionais.'
            : 'O alinhamento de intenção ainda é baixo.',
      },
      {
        key: 'practice_overlap',
        label: 'Cruzamento de práticas',
        matched: practiceScore >= 50,
        score: practiceScore,
        description:
          practiceScore >= 50
            ? 'Existem interesses práticos em comum.'
            : 'As práticas desejadas ainda têm pouca interseção.',
      },
      {
        key: 'availability',
        label: 'Disponibilidade contextual',
        matched: availabilityScore >= 60,
        score: availabilityScore,
        description:
          availabilityScore >= 60
            ? 'A disponibilidade atual favorece interação.'
            : 'A disponibilidade atual reduz a chance imediata de interação.',
      },
      {
        key: 'discovery_mode',
        label: 'Compatibilidade de descoberta',
        matched: discoveryModeScore >= 60,
        score: discoveryModeScore,
        description:
          discoveryModeScore >= 60
            ? 'Os modos de descoberta convivem bem.'
            : 'Os modos de descoberta sugerem ritmos diferentes de exposição.',
      },
      {
        key: 'geography',
        label: 'Proximidade geográfica',
        matched: geographyScore >= 60,
        score: geographyScore,
        description:
          geographyScore >= 60
            ? 'A geografia favorece descoberta e possível interação.'
            : 'A distância ou ausência de contexto geográfico reduz aderência.',
      },
      {
        key: 'readiness',
        label: 'Prontidão do perfil',
        matched: readinessScore >= 70,
        score: readinessScore,
        description:
          readinessScore >= 70
            ? 'Os dois perfis estão razoavelmente prontos para discovery.'
            : 'Ainda há sinais de prontidão baixos em um ou ambos os perfis.',
      },
    ];

    return {
      currentUid: current.userId,
      targetUid: target.userId,
      overallScore,
      intentScore,
      practiceScore,
      availabilityScore,
      discoveryModeScore,
      geographyScore,
      readinessScore,
      reasons,
      generatedAt: Date.now(),
    };
  }
}
