import { BadRequestException } from '@nestjs/common';
import * as crypto from 'node:crypto';

export interface CertificateFiles {
  certificate: string;
  privateKey: string;
  password: string;
}

/** OpenSSL escribe los acentos y la Ñ como \C3\91 */
const decode = (value: string) =>
  value.replace(/(?:\\[0-9A-F]{2})+/gi, (bytes) =>
    Buffer.from(bytes.replaceAll('\\', ''), 'hex').toString('utf8'),
  );

/**
 * Comprueba en este servidor que los archivos son el sello digital (CSD) del RFC y que la
 * contraseña abre su clave. Así nadie factura con un RFC cuyo sello no tiene.
 */
export function readCertificate(files: CertificateFiles, rfc: string, now = new Date()) {
  let cert: crypto.X509Certificate;
  try {
    cert = new crypto.X509Certificate(Buffer.from(files.certificate, 'base64'));
  } catch {
    throw new BadRequestException('El archivo .cer no es un certificado válido.');
  }
  const subject = new Map(
    cert.subject.split('\n').map((line): [string, string] => {
      const at = line.indexOf('=');
      return [line.slice(0, at), decode(line.slice(at + 1))];
    }),
  );
  const owner = (subject.get('x500UniqueIdentifier') ?? subject.get('2.5.4.45') ?? '')
    .split('/')[0]!
    .trim()
    .toUpperCase();
  if (owner !== rfc) {
    throw new BadRequestException(
      owner
        ? `El certificado es del RFC ${owner} y tus datos fiscales dicen ${rfc}.`
        : 'El certificado no indica un RFC. Sube el sello digital (CSD) que descargaste del SAT.',
    );
  }
  // El SAT solo pone la sucursal (OU) en los sellos; la e.firma no la lleva
  if (!subject.get('OU')) {
    throw new BadRequestException(
      'Ese archivo es de tu e.firma. Sube el sello digital (CSD), que se tramita aparte en el SAT.',
    );
  }
  if (new Date(cert.validTo) <= now) {
    throw new BadRequestException('Ese sello digital ya venció. Tramita uno nuevo en el SAT.');
  }
  if (new Date(cert.validFrom) > now) {
    throw new BadRequestException('Ese sello digital todavía no está vigente. Intenta más tarde.');
  }
  let key: crypto.KeyObject;
  try {
    key = crypto.createPrivateKey({
      key: Buffer.from(files.privateKey, 'base64'),
      format: 'der',
      type: 'pkcs8',
      passphrase: files.password,
    });
  } catch {
    throw new BadRequestException(
      'No pudimos abrir el archivo .key. Revisa la contraseña y que sea el archivo del sello digital.',
    );
  }
  if (!cert.checkPrivateKey(key)) {
    throw new BadRequestException('Los archivos .cer y .key no son del mismo sello digital.');
  }
  return {
    rfc: owner,
    holder: subject.get('CN') ?? subject.get('O') ?? owner,
    // El SAT codifica cada dígito del número como un carácter
    serial: Buffer.from(cert.serialNumber, 'hex').toString('latin1').replace(/\D/g, '') || cert.serialNumber,
    validUntil: new Date(cert.validTo).toISOString(),
  };
}
