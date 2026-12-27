# Monoko Haptics

Monoko Haptics es una aplicación web para controlar a distancia la vibración de los mandos Meta Quest y un Lovense Solace Pro. El panel de control y el receptor WebXR del Quest se comunican mediante un servidor Node.js y Socket.IO.

> Este proyecto está en beta. Empieza con intensidad baja, conserva los controles de parada a mano y usa un nombre de sala privado en despliegues públicos.

## Funciones

### Vibración de mandos Quest

- Controles independientes para el mando izquierdo y el derecho.
- Cada pad se maneja con tacto y arrastre: izquierda/derecha cambia la intensidad; arriba/abajo cambia el ritmo. Al soltar el pad, se detiene ese mando.
- **Fijar** mantiene la vibración al soltar el pad. Pulsa otra vez para apagarla.
- **L+R juntos** aplica el gesto o la fijación a los dos mandos.
- **Parar todo** detiene ambos mandos.
- Presets rápidos: **Suave**, **Alternado**, **Onda** y **Ráfaga**.
- Etiquetas para distinguir los canales (por ejemplo, **Base**, **Interno**, **Externo** o **Pulso**); son nombres visuales y no cambian el hardware.
- Modos de uso **Independiente**, **Clon L+R** y **Desfase**, que mantiene el patrón elegido y aplica ritmos distintos a cada mando.
- Tope máximo de intensidad configurable. Si se baja mientras hay vibración activa, el panel ajusta los canales activos al nuevo límite.
- **Fade-out** gradual configurable y **Escalada suave** hasta el tope seleccionado.
- Estado en vivo por canal con intensidad, patrón y estado fijado. La tecla **Esc** detiene ambos mandos.
- Patrones disponibles en **Ajustes de vibración**: constante, pulsos, onda, aceleración, alternado entre manos y reacción al movimiento.
- Ajustes de intensidad, duración del pulso y ritmo.

Los comandos llegan al receptor del Quest, que usa el actuador háptico expuesto por WebXR. La vibración física depende del navegador, el software del visor y las capacidades que exponga para cada mando.

### Control del Solace Pro

- Vincula Lovense Remote mostrando el QR y escaneándolo desde la app Lovense Remote. El Solace Pro debe estar emparejado con esa app.
- El panel muestra el estado del dispositivo y los intentos de reconexión Socket.IO.
- Al mantener un gatillo del Quest y mover esa mano, Monoko traduce el recorrido y la rapidez a comandos Lovense `Stroke` y `Thrusting`.
- El ajuste de suavizado ofrece respuesta **Corta**, **Normal** y **Larga**.
- La sección plegable del Solace incluye un control de prueba y un botón de parada.

### Receptor WebXR del Quest

- Escena inmersiva Three.js con mandos rastreados, guía vertical, reacción rosa a la vibración, partículas flotantes y una onda que se expande por el suelo.
- Mantener cualquiera de los gatillos activa el control del Solace. La altura de la mano al apretar se calibra como centro; moverla unos 7,5 cm arriba o abajo cubre el rango. Una zona muerta de 2 mm por fotograma filtra vibraciones pequeñas y el movimiento se suaviza para reducir el cansancio.
- Un segmento iluminado en la guía vertical muestra el recorrido reciente enviado al Solace. Los anillos de los mandos y las estrellas reaccionan suavemente al movimiento y a la vibración.
- Antes de iniciar WebXR se pueden guardar ajustes locales de eje (Y, Z o combinado), rango de recorrido, tope de velocidad, curva de respuesta y filtro de temblor. Los modos asistidos Onda y Escalada funcionan mientras se mantiene el gatillo.
- Si el navegador admite WebXR DOM Overlay, el mismo panel de ajustes aparece dentro de la experiencia y se puede modificar sin salir de VR. Dentro del Quest, el gatillo recalibra el centro y el botón lateral de agarre pausa o reanuda el Solace.
- Hay un límite opcional de sesión con reducción gradual de velocidad al acercarse al final. Las opciones se guardan localmente en el navegador.
- El receptor y el panel se conectan a la misma sala Socket.IO.

## Estructura

| Archivo | Función |
| --- | --- |
| `server.js` | Servidor estático Express, relay de salas Socket.IO y endpoints Lovense. |
| `public/index.html` | Panel de control, presets rápidos, controles por mano y sección Lovense. |
| `public/controller.js` | Interfaz háptica, presets, sala, socket Lovense y comandos del Solace. |
| `public/quest.html` | Página receptora del Quest. |
| `public/quest.js` | Escena Three.js, entrada WebXR, vibración de mandos y muestreo de movimiento del Solace. |
| `public/style.css` | Estilos compartidos del panel y del receptor Quest. |

## Requisitos

- Node.js 18 o posterior.
- Navegador moderno para el panel de control.
- Meta Quest Browser con soporte WebXR para el receptor.
- Contexto seguro para iniciar WebXR inmersivo: HTTPS o `localhost`. Una dirección de PC en la red local abierta con `http://` desde el Quest puede no exponer WebXR.
- Credenciales de desarrollador Lovense y Lovense Remote para vincular el Solace Pro.

## Ejecución local

Desde la carpeta del proyecto:

```sh
npm install
npm start
```

Abre `http://localhost:3000` en la computadora para usar el panel. Para WebXR en el Quest, usa un despliegue HTTPS o una configuración local segura; `http://localhost` en la computadora no convierte en seguro un enlace LAN distinto abierto en el visor.

Ambas páginas deben usar el mismo nombre de sala. El valor inicial es `monoko-room`; cámbialo para pruebas privadas, sobre todo si el sitio está publicado.

## Configuración de Lovense

Define estas variables en la configuración de entorno del hosting. No subas valores reales al repositorio ni los incluyas en JavaScript del cliente.

```env
LOVENSE_DEVELOPER_TOKEN=tu_token_de_desarrollador
LOVENSE_DEVELOPER_KEY=tu_clave_de_desarrollador
```

`LOVENSE_DEVELOPER_KEY` es opcional en el código actual. Si no se define, el servidor usa el token de desarrollador como clave HMAC para generar el token de usuario.

Configura esta URL de callback en el panel de desarrolladores Lovense, reemplazando el dominio por el tuyo:

```text
https://TU-DOMINIO/api/lovense/callback
```

El endpoint de estado de Lovense es:

```text
https://TU-DOMINIO/api/lovense/status
```

El panel usa actualmente `/api/lovense/socket-auth` para obtener un token de usuario; luego conecta con Socket.IO de Lovense y solicita el QR. También existe un endpoint de callback. Los datos enlazados que recibe ese callback se guardan en memoria del servidor y se pierden al reiniciarlo; no hay una base de datos persistente de cuentas.

## Despliegue

Usa un hosting que mantenga procesos Node.js y admita conexiones WebSocket. Configura `npm start` como comando de inicio, añade las variables de Lovense y usa la URL HTTPS del hosting tanto para el panel como para el receptor Quest. Si el auto despliegue está activado, los cambios enviados al repositorio GitHub conectado iniciarán un nuevo despliegue.

## Flujo Socket.IO

- El panel se une con `join` y envía mensajes `haptic` para el mando izquierdo, el derecho o ambos.
- El receptor Quest se une con `join-quest` y recibe esos mensajes hápticos.
- Mientras hay un gatillo mantenido, el Quest envía muestras `solace-motion`; el panel las traduce a comandos Lovense.
- El relay valida nombres de sala y limita intensidad, duración, ritmo y valores de movimiento.

## Endpoints Lovense disponibles

- `POST /api/lovense/qr`: solicita un QR de Lovense mediante la API del servidor.
- `POST /api/lovense/socket-auth`: crea un token de autenticación para el flujo Basic Socket API.
- `POST /api/lovense/command`: endpoint de comando del servidor para usuarios enlazados que estén almacenados por el callback.
- `POST /api/lovense/callback`: recibe el callback de Lovense Remote tras el enlace.
- `GET /api/lovense/status`: indica si el callback está listo y si el token de desarrollador está configurado.

## Limitaciones conocidas

- La vibración WebXR depende de las capacidades que Meta Quest Browser y el software del visor expongan para sus mandos.
- El control del Solace usa un rango `Stroke` y un nivel `Thrusting` por el socket remoto de Lovense. Por eso, el movimiento físico y la latencia de red no reproducen exactamente cada posición de la mano.
- Los datos Lovense recibidos por callback se guardan en memoria, no en almacenamiento persistente.
- Esta beta no incluye cuentas, control de acceso ni autenticación de salas privadas. Usa nombres de sala difíciles de adivinar y compártelos solo con participantes autorizados.

## Licencia

El repositorio no declara una licencia. Añade un archivo `LICENSE` antes de redistribuir el proyecto bajo términos de código abierto.
