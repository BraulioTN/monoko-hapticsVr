# Monoko Haptics — beta de prueba

## Prueba local

1. Instala una versión reciente de Node.js (18 o superior).
2. En esta carpeta ejecuta `npm install` y después `npm start`.
3. En el PC abre `http://localhost:3000`.
4. En el Quest abre `http://IP-DE-TU-PC:3000/quest.html` estando en la misma red Wi-Fi. Sustituye `IP-DE-TU-PC` por la dirección local del PC.
5. En ambos lados deja la misma sala. En el Quest pulsa **Entrar y activar controles** y acepta la entrada a VR.
6. Cuando el panel indique que el Quest está conectado, pulsa **Vibrar**.

## Prueba por Internet

Publica el servidor en un hosting que admita Node.js y Socket.IO, con HTTPS. Abre la dirección HTTPS del panel en el PC y `https://TU-DOMINIO/quest.html` en el navegador del Quest. Ambos deben usar la misma sala. No uses una sala predecible en un despliegue público.

## Qué comprobar

- El panel cambia a “Quest conectado” cuando el receptor entra en la sala.
- El Quest muestra si recibió la orden. Si no hay vibración, revisa el diagnóstico del receptor: algunos navegadores no exponen actuadores hápticos para WebXR.
- Mantén WebXR activo en el Quest; la pestaña web por sí sola no puede acceder a los controles.

La beta transmite órdenes en tiempo real mediante Socket.IO. La vibración física aún requiere validación en el modelo, navegador y versión de software concretos del Quest 2.

## Callback inicial de Lovense

El servidor tiene un endpoint para recibir la notificación de Lovense Remote después de autorizar mediante QR. Tras desplegar este cambio en Render, configura en el panel de desarrolladores de Lovense esta URL:

`https://monoko-hapticsvr.onrender.com/api/lovense/callback`

Comprueba que `https://monoko-hapticsvr.onrender.com/api/lovense/status` responde con `callbackReady: true`. Este endpoint solo confirma la recepción; todavía falta implementar el flujo de QR, asociación segura con una sala y envío de comandos del juguete. No añadas tokens al repositorio.
