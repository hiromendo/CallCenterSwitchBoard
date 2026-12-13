export function greetingFor(route, phone) {
  const es = route.language === 'es'
  const intro = es
    ? 'Hola, soy ' + route.name + ', asistente de inteligencia artificial.'
    : 'Hi, I’m ' + route.name + ', an AI assistant.'
  const how = phone
    ? es
      ? 'Para hablar con una persona, marca cero.'
      : 'Press zero to speak with a person.'
    : es
      ? 'Puedes solicitar una persona usando el botón de tu pantalla.'
      : 'You can request a person using the button on your screen.'
  return [intro, how, route.greeting || (es ? '¿En qué te puedo ayudar?' : 'How can I help?')].join(' ')
}
