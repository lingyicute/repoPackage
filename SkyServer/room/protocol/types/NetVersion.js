export class NetVersion {
  constructor (values = []) {
    this.values = Array.from({ length: 6 }, (_, index) => Number(values[index] ?? 0) & 0xffff)
  }

  static decode (reader) {
    return new NetVersion(Array.from({ length: 6 }, () => reader.readUInt16()))
  }

  encode (writer) {
    for (const value of this.values) {
      writer.writeUInt16(value)
    }
  }
}
