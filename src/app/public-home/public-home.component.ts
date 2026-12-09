import { PUBLIC_AMBIENT_SCENE } from '@core/domain/platform-identity/public-ambient-scene';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PLATFORM_INSTITUTIONAL_IDENTITY } from '@core/domain/platform-identity/platform-institutional-identity.generated';

@Component({
  selector: 'app-public-home',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './public-home.component.html',
  styleUrls: ['../../styles/public-auth-presentation.css', './public-home.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicHomeComponent {
  protected readonly ambientScene = PUBLIC_AMBIENT_SCENE;
  protected readonly institution = PLATFORM_INSTITUTIONAL_IDENTITY;
  protected readonly features = [
    { icon: 'connections', title: 'Conexões e encontros', description: 'Conheça pessoas com desejos, interesses e fantasias compatíveis com os seus.' },
    { icon: 'communities', title: 'Comunidades', description: 'Descubra espaços de conversa sobre interesses e preferências em comum.' },
    { icon: 'chat', title: 'Conversas privadas', description: 'Converse, estabeleça confiança e descubra afinidades no seu ritmo.' },
    { icon: 'media', title: 'Expresse-se', description: 'Compartilhe suas experiências e descubra conteúdos de acordo com seus interesses.' },
  ] as const;
}
