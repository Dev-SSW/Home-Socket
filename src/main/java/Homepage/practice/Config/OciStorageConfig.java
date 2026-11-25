package Homepage.practice.Config;

import com.oracle.bmc.auth.AbstractAuthenticationDetailsProvider;
import com.oracle.bmc.auth.ConfigFileAuthenticationDetailsProvider;
import com.oracle.bmc.auth.InstancePrincipalsAuthenticationDetailsProvider;
import com.oracle.bmc.objectstorage.ObjectStorageClient;
import com.oracle.bmc.ClientConfiguration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** 로컬 config 파일 또는 Compute Instance Principal로 백엔드 전용 OCI 클라이언트를 구성 */
@Configuration
public class OciStorageConfig {
    // 시작 시 인증/설정을 확인하고 종료 시 SDK HTTP 연결 자원을 닫기
    @Bean(destroyMethod = "close")
    public ObjectStorageClient objectStorageClient(
            @Value("${oci.storage.region:}") String region,
            @Value("${oci.storage.namespace:}") String namespace,
            @Value("${oci.storage.bucket:}") String bucket,
            @Value("${oci.storage.auth-mode:config}") String mode,
            @Value("${oci.storage.config-file:~/.oci/config}") String configFile,
            @Value("${oci.storage.profile:DEFAULT}") String profile) throws Exception {

        if (region.isBlank() || namespace.isBlank() || bucket.isBlank()) {
            throw new IllegalStateException("OCI_REGION, OCI_NAMESPACE, OCI_BUCKET를 설정하세요.");
        }

        // 인증 실패 시 다른 방식으로 자동 전환하지 않음
        AbstractAuthenticationDetailsProvider authenticationProvider = switch (mode) {
            case "config" -> new ConfigFileAuthenticationDetailsProvider(configFile, profile);
            case "instance" -> InstancePrincipalsAuthenticationDetailsProvider.builder().build();
            default -> throw new IllegalStateException("OCI_AUTH_MODE는 config거나 instance여야 합니다.");
        };

        return ObjectStorageClient.builder()
                .region(region)
                .configuration(ClientConfiguration.builder()
                        .connectionTimeoutMillis(5000)
                        .readTimeoutMillis(15000)
                        .build())
                .build(authenticationProvider);
    }
}
