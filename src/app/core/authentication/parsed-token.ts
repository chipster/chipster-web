export default class ParsedToken {
  // seconds since the epoch
  exp: number;
  sub: string;
  name: string;
  // the roles separated by spaces, e.g. "client admin"
  roles: string;
}
