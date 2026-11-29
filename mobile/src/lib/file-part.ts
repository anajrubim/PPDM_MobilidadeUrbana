/**
 * Parte de arquivo para FormData no app nativo. O fetch do Expo 57 não aceita mais o formato antigo do React Native
 * ({ uri, name, type }): lança "Unsupported FormDataPart implementation" e o envio falhava sem chegar à API.
 * O `File` do expo-file-system é um Blob e é aceito.
 */
export async function nativeFilePart(uri: string): Promise<Blob> {
  const { File } = await import('expo-file-system');
  return new File(uri) as unknown as Blob;
}
