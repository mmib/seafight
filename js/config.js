// Сетевые настройки. Если в какой-то сети телефоны не соединяются напрямую,
// добавьте сюда свой TURN-сервер.
export const PEER_OPTIONS = {
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      {
        urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
        username: 'peerjs',
        credential: 'peerjsp', // общедоступные данные из поставки PeerJS
      },
    ],
  },
  ...globalThis.SEAFIGHT_PEER, // подмена сервера в автотестах
};
