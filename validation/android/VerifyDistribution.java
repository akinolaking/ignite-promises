import com.android.apksig.ApkVerifier;
import java.io.File;
import java.security.MessageDigest;
import java.util.HexFormat;
public class VerifyDistribution {
 public static void main(String[] args) throws Exception {
   var r=new ApkVerifier.Builder(new File(args[0])).build().verify();
   if(!r.isVerified()||(!r.isVerifiedUsingV2Scheme()&&!r.isVerifiedUsingV3Scheme())||r.getSignerCertificates().size()!=1)
      throw new IllegalStateException("APK must be verified using an approved signature scheme and a single certificate");
   var cert=r.getSignerCertificates().get(0);
   System.out.println(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded())));
 }
}
