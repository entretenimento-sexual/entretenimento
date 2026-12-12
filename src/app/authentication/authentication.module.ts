// src\app\authentication\authentication.module.ts
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { ReactiveFormsModule } from '@angular/forms';

// Importe o RouterModule se este módulo tiver rotas
import { RouterModule } from '@angular/router';
import { LoginComponent } from './login-component/login-component';
import { AuthenticationRoutingModule } from './authentication-routing.module';
import { EmailInputModalComponent } from './email-input-modal/email-input-modal.component';
import { PublicHomeComponent } from '../public-home/public-home.component';

@NgModule({
  declarations: [
    LoginComponent,
  ],

  imports: [
    CommonModule,
    A11yModule,
    ReactiveFormsModule,
    RouterModule,
    AuthenticationRoutingModule, // Se este módulo tiver rotas
    EmailInputModalComponent,
    PublicHomeComponent,

  ],

  exports: [
    LoginComponent,
    
  ],

})
export class AuthenticationModule { }
