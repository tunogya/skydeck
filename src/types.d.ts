declare module "*.svg" {
  const content: string;
  export default content;
}

declare module "*.png" {
  const content: string;
  export default content;
}

declare module "*.jpg" {
  const content: string;
  export default content;
}

declare module "*.woff2" {
  const base64: string;
  export default base64;
}

declare module "*/package.json" {
  export const version: string;
}
